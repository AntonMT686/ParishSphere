"""Online donations API: public (no sign-in), member portal, gateway webhook and staff screens."""

from __future__ import annotations

import hmac
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, or_, select

from app.common.audit import changes, client_ip, record_audit
from app.common.pagination import Page, PageQuery, apply_sort, paginate
from app.common.ratelimit import counter
from app.common.storage import content_disposition
from app.core.config import get_settings
from app.core.errors import AppError, NotFound, ValidationFailed
from app.core.security import encrypt_secret
from app.db.tenant import TenantDescriptor
from app.modules.donations import service as svc
from app.modules.donations.gateway import TestGateway
from app.modules.donations.models import Donation, DonationPurpose, PaymentGatewayEvent
from app.modules.finance.documents import transaction_receipt_pdf
from app.modules.finance.models import FinAccount, FinCategory, FinTransaction
from app.modules.identity.deps import Auth
from app.modules.org_units.models import OrgUnit
from app.modules.parish.models import ParishProfile
from app.modules.people.models import Family
from app.modules.portal.router import Portal
from app.modules.rbac.deps import require_perm
from app.modules.rbac.service import PermissionScope
from app.tenancy.deps import CurrentTenant, TenantSession

public_router = APIRouter(prefix="/public/donations", tags=["donations (public)"])
webhook_router = APIRouter(prefix="/public/payments", tags=["donations (public)"])
portal_router = APIRouter(prefix="/portal/donate", tags=["portal"])
staff_router = APIRouter(tags=["donations"])

CanView = Annotated[PermissionScope, Depends(require_perm("donation.view", parish_wide=True))]
CanConfigure = Annotated[PermissionScope, Depends(require_perm("donation.configure", parish_wide=True))]


class TooManyAttempts(AppError):
    status_code = 429
    code = "RATE_LIMITED"
    message = "Too many donation attempts. Please try again later."


# ============================================================================ schemas
class PurposeOut(BaseModel):
    id: str
    code: str
    name: str
    name_local: str | None
    description: str | None
    suggested_amounts: list[int]
    to_family_anbiyam: bool


class DonateConfig(BaseModel):
    available: bool
    parish_name: str
    gateway: str
    allow_anonymous: bool
    min_amount: Decimal
    max_amount: Decimal
    receipt_note: str | None
    purposes: list[PurposeOut]


class DonateIn(BaseModel):
    purpose_id: str = Field(max_length=26)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    donor_name: str | None = Field(default=None, max_length=200)
    donor_email: EmailStr | None = None
    donor_phone: str | None = Field(default=None, max_length=30)
    is_anonymous: bool = False
    message: str | None = Field(default=None, max_length=500)


class Prefill(BaseModel):
    name: str | None
    email: str | None
    contact: str | None


class CheckoutOut(BaseModel):
    """Everything the browser needs to open the gateway's checkout (no secrets)."""

    donation_id: str
    code: str
    token: str
    gateway: str
    key_id: str
    order_id: str
    amount_paise: int
    currency: str
    parish_name: str
    description: str
    prefill: Prefill


class VerifyIn(BaseModel):
    token: str = Field(max_length=64)
    razorpay_order_id: str = Field(max_length=64)
    razorpay_payment_id: str = Field(max_length=64)
    razorpay_signature: str = Field(max_length=128)


class TestPayIn(BaseModel):
    token: str = Field(max_length=64)
    succeed: bool = True


class DonationStatusOut(BaseModel):
    id: str
    code: str
    status: str
    amount: Decimal
    purpose: str
    donor_name: str | None
    is_anonymous: bool
    paid_at: datetime | None
    failure_reason: str | None
    receipt_available: bool


class DonationOut(BaseModel):
    id: str
    code: str
    created_at: datetime
    status: str
    amount: Decimal
    refunded_amount: Decimal
    purpose: str
    donor: str
    donor_email: str | None
    donor_phone: str | None
    is_anonymous: bool
    message: str | None
    family: str | None
    family_id: str | None
    organisation: str | None
    channel: str
    gateway: str
    gateway_order_id: str
    gateway_payment_id: str | None
    payment_method: str | None
    paid_at: datetime | None
    failure_reason: str | None
    transaction_id: str | None
    transaction_code: str | None


class GatewayEventOut(BaseModel):
    event_type: str
    outcome: str
    received_at: datetime
    summary: dict[str, Any]


class DonationDetail(DonationOut):
    events: list[GatewayEventOut]


class SettingsOut(BaseModel):
    enabled: bool
    gateway: str
    razorpay_key_id: str | None
    has_key_secret: bool
    has_webhook_secret: bool
    webhook_url: str
    account_id: str | None
    public_enabled: bool
    allow_anonymous: bool
    min_amount: Decimal
    max_amount: Decimal
    receipt_note: str | None
    test_gateway_allowed: bool


class SettingsIn(BaseModel):
    enabled: bool
    gateway: str = Field(pattern=r"^(RAZORPAY|TEST)$")
    razorpay_key_id: str | None = Field(default=None, max_length=64)
    razorpay_key_secret: str | None = Field(
        default=None, max_length=128, description="Write-only; omit to keep"
    )
    razorpay_webhook_secret: str | None = Field(
        default=None, max_length=128, description="Write-only; omit to keep"
    )
    account_id: str | None = Field(default=None, max_length=26)
    public_enabled: bool = True
    allow_anonymous: bool = True
    min_amount: Decimal = Field(default=Decimal("10"), ge=1, max_digits=12, decimal_places=2)
    max_amount: Decimal = Field(default=Decimal("500000"), ge=1, max_digits=12, decimal_places=2)
    receipt_note: str | None = Field(default=None, max_length=1000)


class PurposeAdminOut(PurposeOut):
    category_id: str
    category: str
    org_unit_id: str | None
    org_unit: str | None
    is_public: bool
    is_active: bool
    sort_order: int


class PurposeIn(BaseModel):
    code: str = Field(min_length=2, max_length=30, pattern=r"^[A-Za-z0-9_]+$")
    name: str = Field(min_length=2, max_length=150)
    name_local: str | None = Field(default=None, max_length=150)
    description: str | None = Field(default=None, max_length=1000)
    category_id: str = Field(max_length=26)
    org_unit_id: str | None = Field(default=None, max_length=26)
    to_family_anbiyam: bool = False
    suggested_amounts: list[int] = Field(default_factory=list, max_length=6)
    is_public: bool = True
    is_active: bool = True
    sort_order: int = 100


# ============================================================================ helpers
def _purpose_out(p: DonationPurpose) -> PurposeOut:
    return PurposeOut(
        id=p.public_id,
        code=p.code,
        name=p.name,
        name_local=p.name_local,
        description=p.description,
        suggested_amounts=list(p.suggested_amounts or []),
        to_family_anbiyam=p.to_family_anbiyam,
    )


def _purposes(db: Any, public: bool) -> list[DonationPurpose]:
    stmt = select(DonationPurpose).where(
        DonationPurpose.is_deleted.is_(False), DonationPurpose.is_active.is_(True)
    )
    if public:
        stmt = stmt.where(DonationPurpose.is_public.is_(True), DonationPurpose.to_family_anbiyam.is_(False))
    return list(db.scalars(stmt.order_by(DonationPurpose.sort_order, DonationPurpose.name)))


def _parish_name(db: Any, tenant: TenantDescriptor) -> str:
    prof = db.get(ParishProfile, 1)
    return prof.name if prof else tenant.name


def _config(db: Any, tenant: TenantDescriptor, public: bool) -> DonateConfig:
    s = svc.settings_row(db)
    available = s.enabled and s.account_id is not None and (s.public_enabled or not public)
    if available:
        try:
            svc.gateway_for(db, tenant, s)
        except svc.PaymentsDisabled:
            available = False
    return DonateConfig(
        available=available,
        parish_name=_parish_name(db, tenant),
        gateway=s.gateway,
        allow_anonymous=s.allow_anonymous,
        min_amount=s.min_amount,
        max_amount=s.max_amount,
        receipt_note=s.receipt_note,
        purposes=[_purpose_out(p) for p in _purposes(db, public)] if available else [],
    )


def _purpose(db: Any, public_id: str) -> DonationPurpose:
    p = db.scalar(
        select(DonationPurpose).where(
            DonationPurpose.public_id == public_id, DonationPurpose.is_deleted.is_(False)
        )
    )
    if p is None:
        raise NotFound("Donation purpose not found")
    return p


def _checkout(db: Any, tenant: TenantDescriptor, d: Donation, gw_key: str) -> CheckoutOut:
    purpose = db.get(DonationPurpose, d.purpose_id)
    return CheckoutOut(
        donation_id=d.public_id,
        code=d.code,
        token=d.receipt_token,
        gateway=d.gateway,
        key_id=gw_key,
        order_id=d.gateway_order_id,
        amount_paise=int(d.amount * 100),
        currency=d.currency,
        parish_name=_parish_name(db, tenant),
        description=f"{purpose.name if purpose else 'Donation'} · {d.code}",
        prefill=Prefill(
            name=None if d.is_anonymous else d.donor_name, email=d.donor_email, contact=d.donor_phone
        ),
    )


def _with_token(db: Any, donation_id: str, token: str) -> Donation:
    d = svc.get_donation(db, donation_id)
    if not hmac.compare_digest(d.receipt_token, token or ""):
        raise NotFound("Donation not found")
    return d


def _status_out(db: Any, d: Donation) -> DonationStatusOut:
    purpose = db.get(DonationPurpose, d.purpose_id)
    return DonationStatusOut(
        id=d.public_id,
        code=d.code,
        status=d.status,
        amount=d.amount,
        purpose=purpose.name if purpose else "",
        donor_name=None if d.is_anonymous else d.donor_name,
        is_anonymous=d.is_anonymous,
        paid_at=d.paid_at,
        failure_reason=d.failure_reason,
        receipt_available=d.status == "PAID" and d.transaction_id is not None,
    )


def _limit(tenant: TenantDescriptor, request: Request) -> None:
    if counter().hit(f"donate:{tenant.code}:{client_ip(request)}", 3600) > 30:
        raise TooManyAttempts()


def _create(
    db: Any,
    tenant: TenantDescriptor,
    request: Request,
    body: DonateIn,
    *,
    family: Family | None,
    channel: str,
    user_id: int | None,
) -> CheckoutOut:
    d, gw = svc.create_donation(
        db,
        tenant,
        purpose=_purpose(db, body.purpose_id),
        amount=body.amount,
        donor_name=body.donor_name,
        donor_email=str(body.donor_email) if body.donor_email else None,
        donor_phone=body.donor_phone,
        is_anonymous=body.is_anonymous,
        message=body.message,
        family=family,
        channel=channel,
        user_id=user_id,
        ip=client_ip(request),
    )
    return _checkout(db, tenant, d, gw.key_id)


# ============================================================================ public (donors without a login)
@public_router.get("/config", response_model=DonateConfig)
def public_config(tenant: CurrentTenant, db: TenantSession) -> DonateConfig:
    return _config(db, tenant, public=True)


@public_router.post("", response_model=CheckoutOut, status_code=201)
def public_donate(body: DonateIn, request: Request, tenant: CurrentTenant, db: TenantSession) -> CheckoutOut:
    _limit(tenant, request)
    if not svc.settings_row(db).public_enabled:
        raise svc.PaymentsDisabled()
    return _create(db, tenant, request, body, family=None, channel="PUBLIC", user_id=None)


@public_router.post("/{donation_id}/verify", response_model=DonationStatusOut)
def verify(donation_id: str, body: VerifyIn, tenant: CurrentTenant, db: TenantSession) -> DonationStatusOut:
    d = _with_token(db, donation_id, body.token)
    svc.confirm_checkout(
        db, tenant, d, body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature
    )
    return _status_out(db, d)


@public_router.post("/{donation_id}/test-pay", response_model=dict[str, str])
def test_pay(donation_id: str, body: TestPayIn, tenant: CurrentTenant, db: TenantSession) -> dict[str, str]:
    """The test gateway's checkout page (development and demos only): returns what Razorpay would."""
    d = _with_token(db, donation_id, body.token)
    if d.gateway != "TEST" or get_settings().is_production:
        raise NotFound("Not available")
    gw = svc.gateway_for(db, tenant)
    assert isinstance(gw, TestGateway)
    return gw.pay(d.gateway_order_id, int(d.amount * 100), body.succeed)


@public_router.get("/{donation_id}", response_model=DonationStatusOut)
def donation_status(
    donation_id: str, token: Annotated[str, Query(max_length=64)], db: TenantSession
) -> DonationStatusOut:
    return _status_out(db, _with_token(db, donation_id, token))


@public_router.get("/{donation_id}/receipt.pdf")
def receipt(
    donation_id: str, token: Annotated[str, Query(max_length=64)], tenant: CurrentTenant, db: TenantSession
) -> Response:
    d = _with_token(db, donation_id, token)
    t = db.get(FinTransaction, d.transaction_id) if d.transaction_id else None
    if d.status != "PAID" or t is None:
        raise NotFound("The receipt is available once the payment is confirmed")
    pdf = transaction_receipt_pdf(db, tenant, t, "Online donation")
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": content_disposition(f"receipt-{d.code}.pdf"),
            "Cache-Control": "no-store",
        },
    )


async def raw_body(request: Request) -> bytes:
    return await request.body()


@webhook_router.post("/webhook")
def webhook(
    body: Annotated[bytes, Depends(raw_body)],
    tenant: CurrentTenant,
    db: TenantSession,
    x_razorpay_signature: Annotated[str, Header()] = "",
    x_razorpay_event_id: Annotated[str | None, Header()] = None,
) -> dict[str, str]:
    """Razorpay webhook (configure https://<parish>.<domain>/api/v1/public/payments/webhook)."""
    return {"status": svc.handle_webhook(db, tenant, body, x_razorpay_signature, x_razorpay_event_id)}


# ============================================================================ member portal
@portal_router.get("/config", response_model=DonateConfig)
def portal_config(p: Portal, db: TenantSession) -> DonateConfig:
    cfg = _config(db, p.auth.tenant, public=False)
    if p.family.anbiyam_id is None:
        cfg.purposes = [x for x in cfg.purposes if not x.to_family_anbiyam]
    return cfg


@portal_router.post("", response_model=CheckoutOut, status_code=201)
def portal_donate(body: DonateIn, request: Request, p: Portal, db: TenantSession) -> CheckoutOut:
    _limit(p.auth.tenant, request)
    if not body.is_anonymous and not body.donor_name:
        body.donor_name = f"{p.family.family_name} family"
    return _create(
        db, p.auth.tenant, request, body, family=p.family, channel="PORTAL", user_id=p.auth.user.id
    )


# ============================================================================ staff
def _donation_out(db: Any, d: Donation) -> DonationOut:
    purpose = db.get(DonationPurpose, d.purpose_id)
    fam = db.get(Family, d.family_id) if d.family_id else None
    unit = db.get(OrgUnit, d.org_unit_id) if d.org_unit_id else None
    t = db.get(FinTransaction, d.transaction_id) if d.transaction_id else None
    donor = "Anonymous" if d.is_anonymous else (d.donor_name or (f"{fam.family_name} family" if fam else "—"))
    return DonationOut(
        id=d.public_id,
        code=d.code,
        created_at=d.created_at,
        status=d.status,
        amount=d.amount,
        refunded_amount=d.refunded_amount,
        purpose=purpose.name if purpose else "",
        donor=donor,
        donor_email=d.donor_email,
        donor_phone=d.donor_phone,
        is_anonymous=d.is_anonymous,
        message=d.message,
        family=f"{fam.family_name} ({fam.code})" if fam else None,
        family_id=fam.public_id if fam else None,
        organisation=unit.name if unit else None,
        channel=d.channel,
        gateway=d.gateway,
        gateway_order_id=d.gateway_order_id,
        gateway_payment_id=d.gateway_payment_id,
        payment_method=d.payment_method,
        paid_at=d.paid_at,
        failure_reason=d.failure_reason,
        transaction_id=t.public_id if t else None,
        transaction_code=t.code if t else None,
    )


@staff_router.get("/donations", response_model=Page[DonationOut])
def list_donations(
    _: CanView,
    db: TenantSession,
    params: PageQuery,
    status: Annotated[str | None, Query(max_length=12)] = None,
    purpose: Annotated[str | None, Query(max_length=26)] = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> Page[DonationOut]:
    stmt = select(Donation).where(Donation.is_deleted.is_(False))
    if status:
        stmt = stmt.where(Donation.status == status)
    if purpose:
        stmt = stmt.where(Donation.purpose_id == _purpose(db, purpose).id)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Donation.code.ilike(like),
                Donation.donor_name.ilike(like),
                Donation.donor_email.ilike(like),
                Donation.gateway_payment_id.ilike(like),
                Donation.gateway_order_id.ilike(like),
            )
        )
    if date_from:
        stmt = stmt.where(func.date(Donation.created_at) >= date_from)
    if date_to:
        stmt = stmt.where(func.date(Donation.created_at) <= date_to)
    stmt = apply_sort(
        stmt,
        params.sort,
        {"created_at": Donation.created_at, "amount": Donation.amount},
        [Donation.created_at.desc(), Donation.id.desc()],
    )
    return paginate(db, stmt, params, lambda d: _donation_out(db, d))


@staff_router.get("/donations/{donation_id}", response_model=DonationDetail)
def donation_detail(donation_id: str, _: CanView, db: TenantSession) -> DonationDetail:
    d = svc.get_donation(db, donation_id)
    events = db.scalars(
        select(PaymentGatewayEvent)
        .where(PaymentGatewayEvent.donation_id == d.id)
        .order_by(PaymentGatewayEvent.id)
    )
    return DonationDetail(
        **_donation_out(db, d).model_dump(),
        events=[
            GatewayEventOut(
                event_type=e.event_type, outcome=e.outcome, received_at=e.received_at, summary=e.summary
            )
            for e in events
        ],
    )


def _settings_out(db: Any, tenant: TenantDescriptor) -> SettingsOut:
    s = svc.settings_row(db)
    acc = db.get(FinAccount, s.account_id) if s.account_id else None
    base = get_settings().app_url_template.format(subdomain=tenant.subdomain)
    return SettingsOut(
        enabled=s.enabled,
        gateway=s.gateway,
        razorpay_key_id=s.razorpay_key_id,
        has_key_secret=s.razorpay_key_secret is not None,
        has_webhook_secret=s.razorpay_webhook_secret is not None,
        webhook_url=f"{base}/api/v1/public/payments/webhook",
        account_id=acc.public_id if acc else None,
        public_enabled=s.public_enabled,
        allow_anonymous=s.allow_anonymous,
        min_amount=s.min_amount,
        max_amount=s.max_amount,
        receipt_note=s.receipt_note,
        test_gateway_allowed=not get_settings().is_production,
    )


@staff_router.get("/donation-settings", response_model=SettingsOut)
def read_settings(_: CanConfigure, auth: Auth, db: TenantSession) -> SettingsOut:
    return _settings_out(db, auth.tenant)


@staff_router.put("/donation-settings", response_model=SettingsOut)
def write_settings(
    body: SettingsIn, request: Request, _: CanConfigure, auth: Auth, db: TenantSession
) -> SettingsOut:
    s = svc.settings_row(db)
    if body.gateway == "TEST" and get_settings().is_production:
        raise ValidationFailed(
            details=[{"field": "gateway", "message": "The test gateway is not allowed in production"}]
        )
    if body.min_amount > body.max_amount:
        raise ValidationFailed(details=[{"field": "min_amount", "message": "Higher than the maximum"}])
    acc = None
    if body.account_id:
        acc = db.scalar(
            select(FinAccount).where(
                FinAccount.public_id == body.account_id, FinAccount.is_deleted.is_(False)
            )
        )
        if acc is None or not acc.is_active or acc.org_unit_id is not None:
            raise ValidationFailed(
                details=[{"field": "account_id", "message": "Choose an active parish account"}]
            )
    if body.enabled and acc is None:
        raise ValidationFailed(
            details=[{"field": "account_id", "message": "Choose the account that receives donations"}]
        )
    s.enabled, s.gateway, s.account_id = body.enabled, body.gateway, acc.id if acc else None
    s.razorpay_key_id = (body.razorpay_key_id or "").strip() or None
    if body.razorpay_key_secret:
        s.razorpay_key_secret = encrypt_secret(body.razorpay_key_secret.strip())
    if body.razorpay_webhook_secret:
        s.razorpay_webhook_secret = encrypt_secret(body.razorpay_webhook_secret.strip())
    s.public_enabled, s.allow_anonymous = body.public_enabled, body.allow_anonymous
    s.min_amount, s.max_amount, s.receipt_note = body.min_amount, body.max_amount, body.receipt_note
    s.updated_by = auth.user.id
    if (
        body.enabled
        and body.gateway == "RAZORPAY"
        and not (s.razorpay_key_id and s.razorpay_key_secret and s.razorpay_webhook_secret)
    ):
        raise ValidationFailed(
            details=[
                {"field": "razorpay_key_id", "message": "Enter the key id, key secret and webhook secret"}
            ]
        )
    record_audit(
        db,
        action="DONATION_SETTINGS_UPDATED",
        module=svc.MODULE,
        user_id=auth.user.id,
        request=request,
        entity_type="donation_settings",
        new={
            **body.model_dump(exclude={"razorpay_key_secret", "razorpay_webhook_secret"}, mode="json"),
            "key_secret_changed": bool(body.razorpay_key_secret),
            "webhook_secret_changed": bool(body.razorpay_webhook_secret),
        },
    )
    return _settings_out(db, auth.tenant)


def _purpose_admin(db: Any, p: DonationPurpose) -> PurposeAdminOut:
    cat = db.get(FinCategory, p.category_id)
    unit = db.get(OrgUnit, p.org_unit_id) if p.org_unit_id else None
    return PurposeAdminOut(
        **_purpose_out(p).model_dump(),
        category_id=cat.public_id,
        category=cat.name,
        org_unit_id=unit.public_id if unit else None,
        org_unit=unit.name if unit else None,
        is_public=p.is_public,
        is_active=p.is_active,
        sort_order=p.sort_order,
    )


@staff_router.get("/donation-purposes", response_model=list[PurposeAdminOut])
def list_purposes(_: CanView, db: TenantSession) -> list[PurposeAdminOut]:
    rows = db.scalars(
        select(DonationPurpose)
        .where(DonationPurpose.is_deleted.is_(False))
        .order_by(DonationPurpose.sort_order)
    )
    return [_purpose_admin(db, p) for p in rows]


def _apply_purpose(db: Any, p: DonationPurpose, body: PurposeIn) -> None:
    cat = db.scalar(select(FinCategory).where(FinCategory.public_id == body.category_id))
    if cat is None or cat.kind != "INCOME" or not cat.is_active:
        raise ValidationFailed(
            details=[{"field": "category_id", "message": "Choose an active income category"}]
        )
    unit = None
    if body.org_unit_id:
        unit = db.scalar(
            select(OrgUnit).where(OrgUnit.public_id == body.org_unit_id, OrgUnit.is_deleted.is_(False))
        )
        if unit is None:
            raise ValidationFailed(details=[{"field": "org_unit_id", "message": "Organisation not found"}])
    if unit and body.to_family_anbiyam:
        raise ValidationFailed(
            details=[
                {"field": "org_unit_id", "message": "Choose either an organisation or the family's Anbiyam"}
            ]
        )
    data = body.model_dump(exclude={"category_id", "org_unit_id"})
    data["code"] = body.code.upper()
    data["suggested_amounts"] = [a for a in body.suggested_amounts if 0 < a <= 10_000_000]
    for k, v in data.items():
        setattr(p, k, v)
    p.category_id, p.org_unit_id = cat.id, unit.id if unit else None
    if p.to_family_anbiyam:
        p.is_public = False  # external donors have no family


@staff_router.post("/donation-purposes", response_model=PurposeAdminOut, status_code=201)
def create_purpose(
    body: PurposeIn, request: Request, _: CanConfigure, auth: Auth, db: TenantSession
) -> PurposeAdminOut:
    if db.scalar(select(DonationPurpose.id).where(DonationPurpose.code == body.code.upper())):
        raise ValidationFailed(details=[{"field": "code", "message": "This code is already used"}])
    p = DonationPurpose(created_by=auth.user.id)
    _apply_purpose(db, p, body)
    db.add(p)
    db.flush()
    record_audit(
        db,
        action="CREATE",
        module=svc.MODULE,
        user_id=auth.user.id,
        request=request,
        entity_type="donation_purpose",
        entity_id=p.code,
    )
    return _purpose_admin(db, p)


@staff_router.put("/donation-purposes/{purpose_id}", response_model=PurposeAdminOut)
def update_purpose(
    purpose_id: str, body: PurposeIn, request: Request, _: CanConfigure, auth: Auth, db: TenantSession
) -> PurposeAdminOut:
    p = _purpose(db, purpose_id)
    clash = db.scalar(
        select(DonationPurpose.id).where(
            DonationPurpose.code == body.code.upper(), DonationPurpose.id != p.id
        )
    )
    if clash:
        raise ValidationFailed(details=[{"field": "code", "message": "This code is already used"}])
    _apply_purpose(db, p, body)
    old, new = changes(p)
    p.updated_by = auth.user.id
    record_audit(
        db,
        action="UPDATE",
        module=svc.MODULE,
        user_id=auth.user.id,
        request=request,
        entity_type="donation_purpose",
        entity_id=p.code,
        old=old,
        new=new,
    )
    return _purpose_admin(db, p)
