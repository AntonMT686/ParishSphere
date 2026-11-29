"""Online donations. Only gateway references are stored – never card numbers, CVV or bank credentials."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, LargeBinary, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import IdMixin, PublicIdMixin, StandardMixin, TenantBase, utcnow

MONEY = Numeric(14, 2)
# CREATED (order made, donor at checkout) → PROCESSING (paid, waiting for capture) → PAID (in the ledger)
# | FAILED | REFUNDED (fully refunded; partial refunds keep PAID and record refunded_amount)
DONATION_STATUSES = ("CREATED", "PROCESSING", "PAID", "FAILED", "REFUNDED")


class DonationSettings(TenantBase):
    """The parish's payment configuration. Exactly one row (id = 1). Secrets are encrypted (Fernet)."""

    __tablename__ = "donation_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    gateway: Mapped[str] = mapped_column(String(15), nullable=False, default="TEST")  # RAZORPAY | TEST
    razorpay_key_id: Mapped[str | None] = mapped_column(String(64))
    razorpay_key_secret: Mapped[bytes | None] = mapped_column(LargeBinary)
    razorpay_webhook_secret: Mapped[bytes | None] = mapped_column(LargeBinary)
    account_id: Mapped[int | None] = mapped_column(ForeignKey("fin_accounts.id"))  # where gifts are credited
    public_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )  # donors without login
    allow_anonymous: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    min_amount: Mapped[Decimal] = mapped_column(MONEY, nullable=False, default=Decimal("10.00"))
    max_amount: Mapped[Decimal] = mapped_column(MONEY, nullable=False, default=Decimal("500000.00"))
    receipt_note: Mapped[str | None] = mapped_column(Text)  # e.g. 80G registration details
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utcnow, onupdate=utcnow)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))


class DonationPurpose(StandardMixin, TenantBase):
    """What a gift is for. Decides the ledger category and, optionally, the organisation credited."""

    __tablename__ = "donation_purposes"

    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    name_local: Mapped[str | None] = mapped_column(String(150))
    description: Mapped[str | None] = mapped_column(Text)
    category_id: Mapped[int] = mapped_column(ForeignKey("fin_categories.id"), nullable=False)
    org_unit_id: Mapped[int | None] = mapped_column(ForeignKey("org_units.id"))
    # Credit the donor family's own Anbiyam (portal gifts only).
    to_family_anbiyam: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    suggested_amounts: Mapped[list[int]] = mapped_column(JSON, nullable=False, default=list)
    is_public: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )  # offered to external donors
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=100)


class Donation(StandardMixin, TenantBase):
    __tablename__ = "donations"

    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    purpose_id: Mapped[int] = mapped_column(ForeignKey("donation_purposes.id"), nullable=False, index=True)
    amount: Mapped[Decimal] = mapped_column(MONEY, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="INR")
    donor_name: Mapped[str | None] = mapped_column(String(200))
    donor_email: Mapped[str | None] = mapped_column(String(255))
    donor_phone: Mapped[str | None] = mapped_column(String(30))
    is_anonymous: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    message: Mapped[str | None] = mapped_column(String(500))
    family_id: Mapped[int | None] = mapped_column(ForeignKey("families.id"), index=True)
    org_unit_id: Mapped[int | None] = mapped_column(ForeignKey("org_units.id"))
    channel: Mapped[str] = mapped_column(String(10), nullable=False, default="PUBLIC")  # PUBLIC | PORTAL
    status: Mapped[str] = mapped_column(String(12), nullable=False, default="CREATED", index=True)
    gateway: Mapped[str] = mapped_column(String(15), nullable=False)
    gateway_order_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    gateway_payment_id: Mapped[str | None] = mapped_column(String(64), unique=True)
    payment_method: Mapped[str | None] = mapped_column(String(30))  # upi, card, netbanking, wallet …
    paid_at: Mapped[datetime | None] = mapped_column(DateTime())
    failure_reason: Mapped[str | None] = mapped_column(String(255))
    refunded_amount: Mapped[Decimal] = mapped_column(MONEY, nullable=False, default=Decimal("0.00"))
    transaction_id: Mapped[int | None] = mapped_column(ForeignKey("fin_transactions.id"))
    receipt_token: Mapped[str] = mapped_column(String(64), nullable=False)  # unguessable link for the donor
    client_ip: Mapped[str | None] = mapped_column(String(45))


class PaymentGatewayEvent(IdMixin, PublicIdMixin, TenantBase):
    """Every webhook received, once (idempotency by the gateway's event id)."""

    __tablename__ = "payment_gateway_events"

    gateway: Mapped[str] = mapped_column(String(15), nullable=False)
    event_id: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    event_type: Mapped[str] = mapped_column(String(50), nullable=False)
    donation_id: Mapped[int | None] = mapped_column(ForeignKey("donations.id"), index=True)
    summary: Mapped[dict[str, Any]] = mapped_column(
        JSON, nullable=False, default=dict
    )  # ids, amounts, status
    outcome: Mapped[str] = mapped_column(String(30), nullable=False, default="RECEIVED")
    received_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utcnow)
