"""Online donations: create a gateway order, confirm the payment, post it to the ledger, handle webhooks.

A donation counts only when the gateway confirms it: the checkout signature (HMAC with the key secret)
is verified *and* the payment's status is read back from the gateway (``captured``), or a signed
webhook reports the capture. Then, exactly once, an approved income entry is posted to the ledger
(``source = DONATION``, payment reference = gateway payment id) and the donor gets a receipt.
Refunds reported by webhook post a correction entry against it.
"""

from __future__ import annotations

import hashlib
import json
from datetime import date
from decimal import Decimal
from typing import Any

import structlog
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.audit import record_audit
from app.common.email import send_email
from app.common.sequences import next_code
from app.core.config import get_settings
from app.core.errors import AppError, NotFound, ValidationFailed
from app.core.security import decrypt_secret, generate_token
from app.db.base import utcnow
from app.db.tenant import TenantDescriptor
from app.modules.donations.gateway import Gateway, PaymentInfo, RazorpayGateway, TestGateway
from app.modules.donations.models import Donation, DonationPurpose, DonationSettings, PaymentGatewayEvent
from app.modules.finance import service as fin
from app.modules.finance.models import FinAccount, FinCategory, FinTransaction
from app.modules.people.models import Family
from app.tenancy.seed import register_seeder

log = structlog.get_logger(__name__)
MODULE = "donations"


class PaymentsDisabled(AppError):
    status_code = 409
    code = "DONATIONS_DISABLED"
    message = "Online donations are not available for this parish yet"


class InvalidSignature(AppError):
    status_code = 400
    code = "INVALID_SIGNATURE"
    message = "The payment could not be verified"


# ============================================================================ settings & gateway
def settings_row(db: Session) -> DonationSettings:
    row = db.get(DonationSettings, 1)
    if row is None:
        row = DonationSettings(id=1)
        db.add(row)
        db.flush()
    return row


def gateway_for(db: Session, tenant: TenantDescriptor, s: DonationSettings | None = None) -> Gateway:
    s = s or settings_row(db)
    if s.gateway == "TEST":
        if get_settings().is_production:
            raise PaymentsDisabled(
                "The test gateway cannot be used in production", code="TEST_GATEWAY_IN_PRODUCTION"
            )
        return TestGateway(tenant.code)
    if not (s.razorpay_key_id and s.razorpay_key_secret):
        raise PaymentsDisabled("Razorpay keys are not configured", code="GATEWAY_NOT_CONFIGURED")
    return RazorpayGateway(
        s.razorpay_key_id,
        decrypt_secret(s.razorpay_key_secret),
        decrypt_secret(s.razorpay_webhook_secret) if s.razorpay_webhook_secret else None,
    )


def ready(db: Session) -> DonationSettings:
    s = settings_row(db)
    if not s.enabled or s.account_id is None:
        raise PaymentsDisabled()
    return s


# ============================================================================ seeds
PURPOSES: tuple[tuple[str, str, str, str, bool, list[int]], ...] = (
    # code, name, Tamil name, ledger category, credit the family's Anbiyam, suggested amounts
    ("GENERAL", "General church donation", "பொது ஆலய நன்கொடை", "DONATION", False, [100, 500, 1000, 5000]),
    ("MAINTENANCE", "Church maintenance", "ஆலயப் பராமரிப்பு", "DONATION", False, [500, 1000, 2500]),
    (
        "FESTIVAL",
        "Festival contribution",
        "திருவிழா பங்களிப்பு",
        "FESTIVAL_COLLECTION",
        False,
        [500, 1000, 2000],
    ),
    ("CHARITY", "Charity", "அறப்பணி", "DONATION", False, [250, 500, 1000]),
    ("BUILDING", "Building fund", "கட்டட நிதி", "SPECIAL_CONTRIBUTION", False, [1000, 5000, 10000]),
    ("PROJECTS", "Special projects", "சிறப்புத் திட்டங்கள்", "SPECIAL_CONTRIBUTION", False, [1000, 2500, 5000]),
    ("ANBIYAM", "Anbiyam contribution", "அன்பியப் பங்களிப்பு", "MEMBERSHIP", True, [100, 200, 500]),
)


@register_seeder("donations.defaults", order=75)  # after finance categories (70)
def seed_donations(session: Session, _: dict[str, Any]) -> None:
    settings_row(session)
    have = set(session.scalars(select(DonationPurpose.code)))
    cats = {c.code: c.id for c in session.scalars(select(FinCategory))}
    for order, (code, name, local, cat, anbiyam, amounts) in enumerate(PURPOSES, start=1):
        if code in have or cat not in cats:
            continue
        session.add(
            DonationPurpose(
                code=code,
                name=name,
                name_local=local,
                category_id=cats[cat],
                to_family_anbiyam=anbiyam,
                suggested_amounts=amounts,
                is_public=not anbiyam,
                sort_order=order * 10,
            )
        )


# ============================================================================ donations
def _money(v: Decimal) -> Decimal:
    return Decimal(v).quantize(Decimal("0.01"))


def create_donation(
    db: Session,
    tenant: TenantDescriptor,
    *,
    purpose: DonationPurpose,
    amount: Decimal,
    donor_name: str | None,
    donor_email: str | None,
    donor_phone: str | None,
    is_anonymous: bool,
    message: str | None,
    family: Family | None,
    channel: str,
    user_id: int | None,
    ip: str | None,
) -> tuple[Donation, Gateway]:
    s = ready(db)
    amount = _money(amount)
    if amount < s.min_amount or amount > s.max_amount:
        raise ValidationFailed(
            details=[{"field": "amount", "message": f"Between ₹{s.min_amount:,.0f} and ₹{s.max_amount:,.0f}"}]
        )
    if is_anonymous and not s.allow_anonymous:
        raise ValidationFailed(
            details=[{"field": "is_anonymous", "message": "Anonymous gifts are not accepted"}]
        )
    if not is_anonymous and not (donor_name and donor_name.strip()):
        raise ValidationFailed(details=[{"field": "donor_name", "message": "Enter your name"}])
    if not purpose.is_active or (channel == "PUBLIC" and not purpose.is_public):
        raise NotFound("Donation purpose not found")
    org_unit = purpose.org_unit_id
    if purpose.to_family_anbiyam:
        if family is None or family.anbiyam_id is None:
            raise ValidationFailed(
                details=[{"field": "purpose_id", "message": "Only for families in an Anbiyam"}]
            )
        org_unit = family.anbiyam_id
    gw = gateway_for(db, tenant, s)
    d = Donation(
        code=next_code(db, "DONATION"),
        purpose_id=purpose.id,
        amount=amount,
        donor_name=(donor_name or "").strip() or None,
        donor_email=(donor_email or "").strip().lower() or None,
        donor_phone=(donor_phone or "").strip() or None,
        is_anonymous=is_anonymous,
        message=(message or "").strip() or None,
        family_id=family.id if family else None,
        org_unit_id=org_unit,
        channel=channel,
        status="CREATED",
        gateway=gw.name,
        gateway_order_id="pending",
        receipt_token=generate_token(24),
        client_ip=ip,
        created_by=user_id,
    )
    d.gateway_order_id = gw.create_order(
        int(amount * 100), "INR", d.code, {"donation": d.code, "parish": tenant.code, "purpose": purpose.code}
    )
    db.add(d)
    db.flush()
    return d, gw


def get_donation(db: Session, public_id: str) -> Donation:
    d = db.scalar(select(Donation).where(Donation.public_id == public_id, Donation.is_deleted.is_(False)))
    if d is None:
        raise NotFound("Donation not found")
    return d


def confirm_checkout(
    db: Session, tenant: TenantDescriptor, d: Donation, order_id: str, payment_id: str, signature: str
) -> Donation:
    """The browser's report after checkout: trusted only if signed by the gateway and confirmed by it."""
    gw = gateway_for(db, tenant)
    if order_id != d.gateway_order_id or not gw.verify_checkout(order_id, payment_id, signature):
        record_audit(
            db,
            action="PAYMENT_SIGNATURE_INVALID",
            module=MODULE,
            entity_type="donation",
            entity_id=d.code,
            new={"payment_id": payment_id[:64]},
        )
        db.commit()  # keep the evidence although the request fails
        raise InvalidSignature()
    payment = gw.fetch_payment(payment_id)
    apply_payment(db, tenant, d, payment)
    return d


def apply_payment(db: Session, tenant: TenantDescriptor, d: Donation, p: PaymentInfo) -> None:
    if d.status in ("PAID", "REFUNDED"):
        return  # already done (webhook and browser both report the same payment)
    if p.order_id and p.order_id != d.gateway_order_id:
        raise InvalidSignature("The payment belongs to another order")
    if p.status == "captured":
        if p.amount_paise != int(d.amount * 100):
            d.status, d.failure_reason = "FAILED", "Amount paid does not match the donation"
            log.warning("donation_amount_mismatch", donation=d.code, paid=p.amount_paise)
            return
        mark_paid(db, tenant, d, p)
    elif p.status == "authorized":
        d.status, d.gateway_payment_id = "PROCESSING", p.id
    elif p.status == "failed":
        d.status, d.gateway_payment_id, d.failure_reason = "FAILED", p.id, (p.error or "Payment failed")[:255]


def _payer(d: Donation, db: Session) -> str:
    if d.is_anonymous:
        return "Anonymous donor"
    if d.donor_name:
        return d.donor_name
    fam = db.get(Family, d.family_id) if d.family_id else None
    return f"{fam.family_name} family" if fam else "Online donor"


def mark_paid(db: Session, tenant: TenantDescriptor, d: Donation, p: PaymentInfo) -> None:
    """Post the confirmed gift to the ledger (approved: the gateway has verified it) and send the receipt."""
    s = settings_row(db)
    purpose = db.get(DonationPurpose, d.purpose_id)
    assert purpose is not None
    account = db.get(FinAccount, s.account_id) if s.account_id else None
    if account is None:
        raise PaymentsDisabled("No account is set to receive online donations", code="NO_DONATION_ACCOUNT")
    today = date.today()
    t = fin.new_txn(
        db,
        {
            "txn_date": today,
            "kind": "INCOME",
            "category_id": purpose.category_id,
            "account_id": account.id,
            "org_unit_id": d.org_unit_id if account.org_unit_id is None else account.org_unit_id,
            "amount": d.amount,
            "payment_method": "UPI" if p.method == "upi" else "CARD" if p.method == "card" else "ONLINE",
            "reference_no": p.id,
            "description": f"Online donation – {purpose.name} ({d.code})",
            "payer_payee": _payer(d, db),
            "family_id": d.family_id,
        },
        actor_id=None,  # type: ignore[arg-type]
    )
    t.status, t.source, t.approved_at = "APPROVED", "DONATION", utcnow()
    d.status, d.gateway_payment_id, d.payment_method, d.paid_at = "PAID", p.id, p.method, utcnow()
    d.transaction_id = t.id
    record_audit(
        db,
        action="DONATION_PAID",
        module=MODULE,
        entity_type="donation",
        entity_id=d.code,
        new={"amount": str(d.amount), "payment_id": p.id, "transaction": t.code},
    )
    if d.donor_email:
        _email_receipt(tenant, d, purpose)


def receipt_url(tenant: TenantDescriptor, d: Donation) -> str:
    base = get_settings().app_url_template.format(subdomain=tenant.subdomain)
    return f"{base}/donate/thank-you/{d.public_id}?token={d.receipt_token}"


def _email_receipt(tenant: TenantDescriptor, d: Donation, purpose: DonationPurpose) -> None:
    name = "" if d.is_anonymous or not d.donor_name else f" {d.donor_name}"
    send_email(
        d.donor_email or "",
        f"Thank you for your donation – {tenant.name}",
        f"Dear{name},\n\nThank you for your gift of ₹{d.amount:,.2f} towards {purpose.name}.\n"
        f"Donation {d.code} has been received.\n\nYour receipt: {receipt_url(tenant, d)}\n\n"
        f"May God bless you.\n{tenant.name}\n",
    )


def refund(db: Session, d: Donation, amount_paise: int, refund_id: str) -> None:
    """A refund made on the gateway: post a correction against the original ledger entry."""
    amount = _money(Decimal(amount_paise) / 100)
    if d.transaction_id is None or amount <= 0:
        return
    original = db.get(FinTransaction, d.transaction_id)
    assert original is not None
    remaining = d.amount - d.refunded_amount
    amount = min(amount, remaining)
    if amount <= 0:
        return
    t = fin.new_txn(
        db,
        {
            "txn_date": date.today(),
            "kind": "INCOME",
            "category_id": original.category_id,
            "account_id": original.account_id,
            "org_unit_id": original.org_unit_id,
            "amount": -amount,
            "payment_method": original.payment_method,
            "reference_no": refund_id,
            "description": f"Refund of online donation {d.code}",
            "payer_payee": original.payer_payee,
            "family_id": original.family_id,
            "adjusts_transaction_id": original.id,
        },
        actor_id=None,  # type: ignore[arg-type]
    )
    t.status, t.source, t.approved_at = "APPROVED", "DONATION", utcnow()
    d.refunded_amount = _money(d.refunded_amount + amount)
    if d.refunded_amount >= d.amount:
        d.status = "REFUNDED"
    record_audit(
        db,
        action="DONATION_REFUNDED",
        module=MODULE,
        entity_type="donation",
        entity_id=d.code,
        new={"amount": str(amount), "refund_id": refund_id, "transaction": t.code},
    )


# ============================================================================ webhooks
def handle_webhook(
    db: Session, tenant: TenantDescriptor, body: bytes, signature: str, event_id: str | None
) -> str:
    """Process one signed gateway event, at most once. Returns the outcome (for logs and tests)."""
    s = settings_row(db)
    gw = gateway_for(db, tenant, s)
    if not gw.verify_webhook(body, signature):
        record_audit(
            db, action="WEBHOOK_SIGNATURE_INVALID", module=MODULE, entity_type="webhook", entity_id=gw.name
        )
        db.commit()  # keep the evidence although the request fails
        raise InvalidSignature("Webhook signature mismatch")
    event = json.loads(body)
    eid = event_id or hashlib.sha256(body).hexdigest()
    if db.scalar(select(PaymentGatewayEvent.id).where(PaymentGatewayEvent.event_id == eid)):
        return "DUPLICATE"
    etype = str(event.get("event", ""))
    payload = event.get("payload", {})
    pay = (payload.get("payment") or {}).get("entity") or {}
    ref = (payload.get("refund") or {}).get("entity") or {}
    order_id = pay.get("order_id") or ((payload.get("order") or {}).get("entity") or {}).get("id")
    d = None
    if order_id:
        d = db.scalar(select(Donation).where(Donation.gateway_order_id == order_id))
    elif ref.get("payment_id"):
        d = db.scalar(select(Donation).where(Donation.gateway_payment_id == ref["payment_id"]))
    outcome = "IGNORED"
    if d is not None:
        if etype in ("payment.captured", "order.paid") and pay:
            apply_payment(
                db,
                tenant,
                d,
                PaymentInfo(
                    id=pay["id"],
                    order_id=order_id,
                    status="captured",
                    amount_paise=int(pay.get("amount") or 0),
                    method=pay.get("method"),
                ),
            )
            outcome = d.status
        elif etype == "payment.failed" and pay:
            if d.status not in ("PAID", "REFUNDED"):
                d.status, d.gateway_payment_id = "FAILED", pay.get("id")
                d.failure_reason = (pay.get("error_description") or "Payment failed")[:255]
            outcome = d.status
        elif etype in ("refund.processed", "refund.created") and ref:
            refund(db, d, int(ref.get("amount") or 0), str(ref.get("id")))
            outcome = d.status
    else:
        outcome = "UNKNOWN_ORDER"
    db.add(
        PaymentGatewayEvent(
            gateway=gw.name,
            event_id=eid[:80],
            event_type=etype[:50],
            donation_id=d.id if d else None,
            summary={
                "order_id": order_id,
                "payment_id": pay.get("id") or ref.get("payment_id"),
                "amount": pay.get("amount") or ref.get("amount"),
                "status": pay.get("status") or ref.get("status"),
            },
            outcome=outcome,
        )
    )
    return outcome
