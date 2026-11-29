"""Member portal API (``/portal/*``, families only) and staff side (accounts, requests, settings)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.common.audit import record_audit
from app.common.pagination import Page, PageQuery, paginate
from app.common.storage import content_disposition
from app.core.errors import Conflict, NotFound, PermissionDenied
from app.modules.activities.service import parish_now
from app.modules.attachments.service import AttachmentOut, list_attachments
from app.modules.dashboard.router import _events as upcoming_events
from app.modules.finance.documents import transaction_receipt_pdf
from app.modules.finance.models import FinCategory, FinTransaction
from app.modules.identity.deps import Auth, AuthContext
from app.modules.notices import service as notices
from app.modules.notices.models import Notice
from app.modules.org_units.models import OrgUnit, OrgUnitOfficeBearer, OrgUnitPosition
from app.modules.parish import service as parish
from app.modules.parish.models import ParishProfile, PriestAssignment
from app.modules.people import service as people
from app.modules.people.models import Family, Member, OrgUnitMembership
from app.modules.portal import service as svc
from app.modules.portal.models import PortalRequest
from app.modules.portal.settings import PortalSettings, get_portal_settings, save_portal_settings
from app.modules.rbac.deps import require_perm
from app.modules.rbac.service import PermissionScope
from app.modules.workflow.models import WorkflowInstance
from app.tenancy.deps import TenantSession

router = APIRouter(prefix="/portal", tags=["portal"])
staff_router = APIRouter(tags=["portal (staff)"])


# ============================================================================ access
@dataclass
class PortalCtx:
    auth: AuthContext
    family: Family
    settings: PortalSettings


def portal_ctx(auth: Auth, db: TenantSession) -> PortalCtx:
    if auth.user.account_type != svc.FAMILY or auth.user.family_id is None:
        raise PermissionDenied("The member portal is for family accounts", code="FAMILY_ACCOUNT_REQUIRED")
    settings = get_portal_settings(db)
    if not settings.enabled:
        raise PermissionDenied("The member portal is not available for this parish", code="PORTAL_DISABLED")
    fam = db.get(Family, auth.user.family_id)
    if fam is None or fam.is_deleted or fam.status in ("MERGED", "TRANSFERRED_OUT"):
        raise PermissionDenied("This family is no longer registered here", code="FAMILY_CLOSED")
    return PortalCtx(auth=auth, family=fam, settings=settings)


Portal = Annotated[PortalCtx, Depends(portal_ctx)]


# ============================================================================ schemas
class PortalRef(BaseModel):
    id: str
    name: str


class PortalLeader(BaseModel):
    position: str
    name: str


class PortalAnbiyamOut(BaseModel):
    name: str
    meeting_place: str | None
    meeting_schedule: str | None
    leaders: list[PortalLeader]


class PortalSacraments(BaseModel):
    baptism_date: date | None = None
    baptism_place: str | None = None
    communion_date: date | None = None
    communion_place: str | None = None
    confirmation_date: date | None = None
    confirmation_place: str | None = None
    marriage_date: date | None = None
    marriage_place: str | None = None


class PortalMember(BaseModel):
    id: str
    code: str
    name: str
    first_name: str
    last_name: str | None
    name_local: str | None
    gender: str
    relationship: str
    is_head: bool
    age: int | None
    date_of_birth: date | None = None
    phone: str | None = None
    email: str | None = None
    occupation: str | None = None
    education: str | None = None
    marital_status: str | None = None
    sacraments: PortalSacraments | None = None


class PortalMembershipOut(BaseModel):
    organisation: str
    type: str
    who: str
    joined_on: date


class PortalFamily(BaseModel):
    code: str
    name: str
    name_local: str | None
    address_line1: str | None
    address_line2: str | None
    city: str | None
    state: str | None
    postal_code: str | None
    phone: str | None
    email: str | None
    registered_on: date
    anbiyam: PortalAnbiyamOut | None
    members: list[PortalMember]
    memberships: list[PortalMembershipOut]


class PortalNotice(BaseModel):
    id: str
    title: str
    title_local: str | None
    body: str
    body_local: str | None
    category: str
    is_important: bool
    publish_at: datetime | None
    attachments: list[AttachmentOut] = []


class PortalEventOut(BaseModel):
    id: str
    title: str
    date: date
    organisation: str | None


class PortalContact(BaseModel):
    parish: str
    address: str | None
    phone: str | None
    email: str | None
    website: str | None
    clergy: list[PortalLeader]


class PortalFeatures(BaseModel):
    show_donations: bool
    allow_requests: bool
    show_member_dob: bool


class PortalHomeOut(BaseModel):
    family: PortalRef
    family_code: str
    anbiyam: str | None
    welcome: str | None
    welcome_local: str | None
    notices: list[PortalNotice]
    events: list[PortalEventOut]
    contact: PortalContact
    open_requests: int
    features: PortalFeatures


class PortalDonationOut(BaseModel):
    id: str
    code: str
    date: date
    category: str | None
    description: str
    amount: Decimal
    method: str


class PortalDonationsOut(BaseModel):
    fy_label: str
    total_fy: Decimal
    total_all: Decimal
    items: list[PortalDonationOut]


class PortalRequestIn(BaseModel):
    kind: str = Field(pattern=r"^(UPDATE_FAMILY|UPDATE_MEMBER|ADD_MEMBER|OTHER)$")
    member_id: str | None = Field(default=None, max_length=26)
    changes: dict[str, Any] = Field(default_factory=dict)
    note: str | None = Field(default=None, max_length=2000)


class PortalChangeRow(BaseModel):
    field: str
    old: Any = None
    new: Any = None


class PortalRequestOut(BaseModel):
    id: str
    code: str
    kind: str
    subject: str
    member: PortalRef | None
    family: PortalRef
    family_code: str
    changes: list[PortalChangeRow]
    note: str | None
    status: str
    submitted_at: datetime
    decided_at: datetime | None
    decision_note: str | None
    approval_id: str | None = None


class PortalAccountOut(BaseModel):
    exists: bool
    username: str
    is_active: bool = False
    must_change_password: bool = False
    last_login_at: datetime | None = None
    created_at: datetime | None = None


class PortalAccountIssued(PortalAccountOut):
    temporary_password: str


# ============================================================================ helpers
def _member_out(m: Member, head_id: int | None, s: PortalSettings) -> PortalMember:
    out = PortalMember(
        id=m.public_id,
        code=m.code,
        name=m.full_name,
        first_name=m.first_name,
        last_name=m.last_name,
        name_local=m.name_local,
        gender=m.gender,
        relationship=m.relationship_to_head,
        is_head=m.id == head_id,
        age=people.age_on(m.date_of_birth),
        occupation=m.occupation,
        education=m.education,
        marital_status=m.marital_status,
    )
    if s.show_member_dob:
        out.date_of_birth = m.date_of_birth
    if s.show_member_contacts:
        out.phone, out.email = m.phone, m.email
    if s.show_sacraments:
        out.sacraments = PortalSacraments(**{k: getattr(m, k) for k in PortalSacraments.model_fields})
    return out


def _visible_notices(db: Any, family: Family, limit: int | None = None) -> list[Notice]:
    now = parish_now(db)
    units = svc.family_unit_ids(db, family.id)
    stmt = (
        select(Notice)
        .where(notices.live_clause(now))
        .order_by(Notice.is_important.desc(), Notice.publish_at.desc(), Notice.id.desc())
    )
    rows = [n for n in db.scalars(stmt.limit(300)) if notices.audience_ok(n, units)]
    return rows[:limit] if limit else rows


def _notice_out(n: Notice, attachments: list[AttachmentOut] | None = None) -> PortalNotice:
    return PortalNotice(
        id=n.public_id,
        title=n.title,
        title_local=n.title_local,
        body=n.body,
        body_local=n.body_local,
        category=n.category,
        is_important=n.is_important,
        publish_at=n.published_at or n.publish_at,
        attachments=attachments or [],
    )


def _contact(db: Any) -> PortalContact:
    prof = db.get(ParishProfile, 1)
    clergy = [
        PortalLeader(position=a.role, name=a.priest.display_name)
        for a in db.scalars(parish.current_assignments_stmt().order_by(PriestAssignment.appointed_on))
    ]
    address = (
        ", ".join(x for x in (prof.address_line1, prof.address_line2, prof.city, prof.postal_code) if x)
        if prof
        else None
    )
    return PortalContact(
        parish=prof.name if prof else "",
        address=address or None,
        phone=prof.phone if prof else None,
        email=prof.email if prof else None,
        website=prof.website if prof else None,
        clergy=clergy,
    )


FIELD_LABELS = {
    "phone": "Phone",
    "email": "Email",
    "address_line1": "Address",
    "address_line2": "Address (line 2)",
    "city": "City",
    "state": "State",
    "postal_code": "PIN code",
    "first_name": "First name",
    "last_name": "Last name",
    "name_local": "Name in Tamil",
    "education": "Education",
    "occupation": "Occupation",
    "marital_status": "Marital status",
    "date_of_birth": "Date of birth",
    "gender": "Gender",
    "relationship_to_head": "Relationship to head",
}


def _request_out(db: Any, r: PortalRequest, with_approval: bool = False) -> PortalRequestOut:
    fam = db.get(Family, r.family_id)
    member = db.get(Member, r.member_id) if r.member_id else None
    added = db.get(Member, r.applied_member_id) if r.applied_member_id else None
    out = PortalRequestOut(
        id=r.public_id,
        code=r.code,
        kind=r.kind,
        subject=svc.request_label(r, member),
        member=PortalRef(id=(member or added).public_id, name=(member or added).full_name)
        if (member or added)
        else None,  # type: ignore[union-attr]
        family=PortalRef(id=fam.public_id, name=fam.family_name),
        family_code=fam.code,
        changes=[PortalChangeRow(field=k, old=r.previous.get(k), new=v) for k, v in r.changes.items()],
        note=r.note,
        status=r.status,
        submitted_at=r.created_at,
        decided_at=r.decided_at,
        decision_note=r.decision_note,
    )
    if with_approval:
        inst = db.scalar(
            select(WorkflowInstance)
            .where(WorkflowInstance.entity_type == svc.ENTITY, WorkflowInstance.entity_id == r.public_id)
            .order_by(WorkflowInstance.id.desc())
        )
        out.approval_id = inst.public_id if inst else None
    return out


# ============================================================================ portal (family accounts)
@router.get("/home", response_model=PortalHomeOut)
def home(p: Portal, db: TenantSession) -> PortalHomeOut:
    fam = p.family
    anb = db.get(OrgUnit, fam.anbiyam_id) if fam.anbiyam_id else None
    events = upcoming_events(db, svc.family_unit_ids(db, fam.id), parish_now(db).date())
    open_requests = (
        db.scalar(
            select(func.count())
            .select_from(PortalRequest)
            .where(PortalRequest.family_id == fam.id, PortalRequest.status.in_(("PENDING", "RETURNED")))
        )
        or 0
    )
    return PortalHomeOut(
        family=PortalRef(id=fam.public_id, name=fam.family_name),
        family_code=fam.code,
        anbiyam=anb.name if anb else None,
        welcome=p.settings.welcome_message,
        welcome_local=p.settings.welcome_message_local,
        notices=[_notice_out(n) for n in _visible_notices(db, fam, 4)],
        events=[PortalEventOut(id=e.id, title=e.title, date=e.date, organisation=e.org_unit) for e in events],
        contact=_contact(db),
        open_requests=open_requests,
        features=PortalFeatures(
            show_donations=p.settings.show_donations,
            allow_requests=p.settings.allow_requests,
            show_member_dob=p.settings.show_member_dob,
        ),
    )


@router.get("/family", response_model=PortalFamily)
def family(p: Portal, db: TenantSession) -> PortalFamily:
    fam = p.family
    anb_out = None
    if fam.anbiyam_id and (anb := db.get(OrgUnit, fam.anbiyam_id)) is not None:
        today = date.today()
        leaders = [
            PortalLeader(position=pos.name, name=b.holder_name)
            for b, pos in db.execute(
                select(OrgUnitOfficeBearer, OrgUnitPosition)
                .join(OrgUnitPosition, OrgUnitPosition.id == OrgUnitOfficeBearer.position_id)
                .where(
                    OrgUnitOfficeBearer.org_unit_id == anb.id,
                    OrgUnitOfficeBearer.ended_at.is_(None),
                    OrgUnitOfficeBearer.valid_from <= today,
                )
                .order_by(OrgUnitPosition.sort_order)
            ).all()
        ]
        anb_out = PortalAnbiyamOut(
            name=anb.name,
            meeting_place=anb.meeting_place,
            meeting_schedule=anb.meeting_schedule,
            leaders=leaders,
        )
    members = [m for m in fam.members if m.status == "ACTIVE"]
    by_id = {m.id: m for m in members}
    memberships = []
    for ms, unit in db.execute(
        select(OrgUnitMembership, OrgUnit)
        .join(OrgUnit, OrgUnit.id == OrgUnitMembership.org_unit_id)
        .where(
            OrgUnitMembership.left_on.is_(None),
            (OrgUnitMembership.family_id == fam.id) | OrgUnitMembership.member_id.in_(list(by_id) or [-1]),
        )
        .order_by(OrgUnit.name)
    ).all():
        who = by_id[ms.member_id].full_name if ms.member_id in by_id else f"{fam.family_name} family"
        memberships.append(
            PortalMembershipOut(organisation=unit.name, type=unit.type.name, who=who, joined_on=ms.joined_on)
        )
    return PortalFamily(
        code=fam.code,
        name=fam.family_name,
        name_local=fam.family_name_local,
        address_line1=fam.address_line1,
        address_line2=fam.address_line2,
        city=fam.city,
        state=fam.state,
        postal_code=fam.postal_code,
        phone=fam.phone,
        email=fam.email,
        registered_on=fam.registered_on,
        anbiyam=anb_out,
        members=[
            _member_out(m, fam.head_member_id, p.settings)
            for m in sorted(members, key=lambda m: (m.id != fam.head_member_id, m.id))
        ],
        memberships=memberships,
    )


@router.get("/notices", response_model=list[PortalNotice])
def portal_notices(
    p: Portal, db: TenantSession, category: Annotated[str | None, Query(max_length=15)] = None
) -> list[PortalNotice]:
    rows = _visible_notices(db, p.family)
    return [_notice_out(n) for n in rows if not category or n.category == category]


@router.get("/notices/{notice_id}", response_model=PortalNotice)
def portal_notice(notice_id: str, p: Portal, db: TenantSession) -> PortalNotice:
    n = next((x for x in _visible_notices(db, p.family) if x.public_id == notice_id), None)
    if n is None:
        raise NotFound("Notice not found")
    return _notice_out(n, list_attachments(db, p.auth.tenant, "NOTICE", n.id))


def _donations_stmt(fam: Family) -> Any:
    return select(FinTransaction).where(
        FinTransaction.family_id == fam.id,
        FinTransaction.kind == "INCOME",
        FinTransaction.status == "APPROVED",
        FinTransaction.is_deleted.is_(False),
        FinTransaction.amount > 0,
    )


@router.get("/donations", response_model=PortalDonationsOut)
def donations(p: Portal, db: TenantSession) -> PortalDonationsOut:
    if not p.settings.show_donations:
        raise PermissionDenied("Donation history is not shown in this parish's portal", code="FEATURE_OFF")
    from app.modules.dashboard.router import _fy_label, _fy_start

    rows = list(
        db.scalars(
            _donations_stmt(p.family).order_by(FinTransaction.txn_date.desc(), FinTransaction.id.desc())
        )
    )
    cats = dict(db.execute(select(FinCategory.id, FinCategory.name)).all())
    start = _fy_start(db, date.today())
    return PortalDonationsOut(
        fy_label=_fy_label(start),
        total_fy=sum((t.amount for t in rows if t.txn_date >= start), Decimal("0.00")),
        total_all=sum((t.amount for t in rows), Decimal("0.00")),
        items=[
            PortalDonationOut(
                id=t.public_id,
                code=t.code,
                date=t.txn_date,
                category=cats.get(t.category_id or 0),
                description=t.description,
                amount=t.amount,
                method=t.payment_method,
            )
            for t in rows
        ],
    )


@router.get("/donations/{txn_id}/receipt.pdf")
def donation_receipt(txn_id: str, p: Portal, db: TenantSession) -> Response:
    if not p.settings.show_donations:
        raise PermissionDenied("Donation history is not shown in this parish's portal", code="FEATURE_OFF")
    t = db.scalar(_donations_stmt(p.family).where(FinTransaction.public_id == txn_id))
    if t is None:
        raise NotFound("Donation not found")
    pdf = transaction_receipt_pdf(db, p.auth.tenant, t, f"{p.family.family_name} family (member portal)")
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": content_disposition(f"receipt-{t.code}.pdf"),
            "Cache-Control": "no-store",
        },
    )


@router.get("/requests", response_model=list[PortalRequestOut])
def my_requests(p: Portal, db: TenantSession) -> list[PortalRequestOut]:
    rows = db.scalars(
        select(PortalRequest)
        .where(PortalRequest.family_id == p.family.id)
        .order_by(PortalRequest.id.desc())
        .limit(100)
    )
    return [_request_out(db, r) for r in rows]


@router.post("/requests", response_model=PortalRequestOut, status_code=201)
def create_request(body: PortalRequestIn, p: Portal, db: TenantSession) -> PortalRequestOut:
    if not p.settings.allow_requests:
        raise PermissionDenied("Correction requests are not accepted through the portal", code="FEATURE_OFF")
    member = None
    if body.member_id:
        member = db.scalar(
            select(Member).where(Member.public_id == body.member_id, Member.is_deleted.is_(False))
        )
        if member is None or member.family_id != p.family.id:
            raise NotFound("Member not found")
    r = svc.create_request(
        db,
        p.auth.tenant,
        p.family,
        p.auth.user,
        kind=body.kind,
        member=member,
        changes=body.changes,
        note=body.note,
        allow_dob=p.settings.show_member_dob,
    )
    return _request_out(db, r)


@router.post("/requests/{request_id}/withdraw", response_model=PortalRequestOut)
def withdraw(request_id: str, p: Portal, db: TenantSession) -> PortalRequestOut:
    r = db.scalar(select(PortalRequest).where(PortalRequest.public_id == request_id))
    if r is None or r.family_id != p.family.id:
        raise NotFound("Request not found")
    svc.withdraw_request(db, p.auth.tenant, r, p.auth.user)
    return _request_out(db, r)


# ============================================================================ staff: accounts
FamilyView = Annotated[PermissionScope, Depends(require_perm("family.view"))]
ManagePortal = Annotated[PermissionScope, Depends(require_perm("family.manage_portal"))]


def _family(db: Any, family_id: str, scope: PermissionScope) -> Family:
    return people.get_family(db, family_id, scope)


def _account_out(fam: Family, user: Any) -> PortalAccountOut:
    if user is None:
        return PortalAccountOut(exists=False, username=fam.code)
    return PortalAccountOut(
        exists=True,
        username=user.username.upper(),
        is_active=user.is_active,
        must_change_password=user.must_change_password,
        last_login_at=user.last_login_at,
        created_at=user.created_at,
    )


@staff_router.get("/families/{family_id}/portal-account", response_model=PortalAccountOut)
def account(family_id: str, scope: FamilyView, db: TenantSession) -> PortalAccountOut:
    fam = _family(db, family_id, scope)
    return _account_out(fam, svc.family_account(db, fam))


@staff_router.post("/families/{family_id}/portal-account", response_model=PortalAccountIssued)
def issue_account(
    family_id: str, request: Request, auth: Auth, scope: ManagePortal, db: TenantSession
) -> PortalAccountIssued:
    """Create the family's portal login, or reset its password. The temporary password is shown only once."""
    fam = _family(db, family_id, scope)
    if fam.status in ("MERGED", "TRANSFERRED_OUT"):
        raise Conflict("This family is closed", code="INVALID_STATE")
    existed = svc.family_account(db, fam) is not None
    user, password = svc.enable_account(db, fam, auth.user.id)
    record_audit(
        db,
        action="PORTAL_PASSWORD_RESET" if existed else "PORTAL_ENABLED",
        module=svc.MODULE,
        user_id=auth.user.id,
        request=request,
        entity_type="family",
        entity_id=fam.code,
    )
    db.flush()
    return PortalAccountIssued(**_account_out(fam, user).model_dump(), temporary_password=password)


@staff_router.post("/families/{family_id}/portal-account/disable", response_model=PortalAccountOut)
def disable_account(
    family_id: str, request: Request, auth: Auth, scope: ManagePortal, db: TenantSession
) -> PortalAccountOut:
    fam = _family(db, family_id, scope)
    user = svc.disable_account(db, fam)
    record_audit(
        db,
        action="PORTAL_DISABLED",
        module=svc.MODULE,
        user_id=auth.user.id,
        request=request,
        entity_type="family",
        entity_id=fam.code,
    )
    return _account_out(fam, user)


# ============================================================================ staff: requests
@staff_router.get("/portal-requests", response_model=Page[PortalRequestOut])
def list_requests(
    scope: FamilyView,
    db: TenantSession,
    params: PageQuery,
    status: Annotated[str | None, Query(max_length=15)] = None,
) -> Page[PortalRequestOut]:
    stmt = (
        select(PortalRequest)
        .join(Family, Family.id == PortalRequest.family_id)
        .where(PortalRequest.is_deleted.is_(False), people.family_scope(scope))
        .order_by(PortalRequest.id.desc())
    )
    if status:
        stmt = stmt.where(PortalRequest.status == status)
    return paginate(db, stmt, params, lambda r: _request_out(db, r))


@staff_router.get("/portal-requests/{request_id}", response_model=PortalRequestOut)
def get_request(request_id: str, scope: FamilyView, db: TenantSession) -> PortalRequestOut:
    r = db.scalar(select(PortalRequest).where(PortalRequest.public_id == request_id))
    fam = db.get(Family, r.family_id) if r else None
    if r is None or fam is None or not people.can_access_family(scope, fam):
        raise NotFound("Request not found")
    return _request_out(db, r, with_approval=True)


# ============================================================================ staff: settings
@staff_router.get("/portal-settings", response_model=PortalSettings)
def read_settings(
    _: Annotated[PermissionScope, Depends(require_perm("settings.view"))], db: TenantSession
) -> PortalSettings:
    return get_portal_settings(db)


@staff_router.put("/portal-settings", response_model=PortalSettings)
def write_settings(
    body: PortalSettings,
    request: Request,
    auth: Auth,
    _: Annotated[PermissionScope, Depends(require_perm("settings.update", parish_wide=True))],
    db: TenantSession,
) -> PortalSettings:
    old = get_portal_settings(db).model_dump()
    new = save_portal_settings(db, body.model_dump(), auth.user.id)
    record_audit(
        db,
        action="UPDATE",
        module=svc.MODULE,
        user_id=auth.user.id,
        request=request,
        entity_type="portal_settings",
        old=old,
        new=new.model_dump(),
    )
    return new
