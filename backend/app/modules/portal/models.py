"""Correction requests sent by families from the member portal."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import StandardMixin, TenantBase

REQUEST_KINDS = ("UPDATE_FAMILY", "UPDATE_MEMBER", "ADD_MEMBER", "OTHER")
# PENDING → APPROVED (changes applied) | REJECTED | RETURNED (sent back with a comment) | WITHDRAWN
REQUEST_STATUSES = ("PENDING", "APPROVED", "REJECTED", "RETURNED", "WITHDRAWN")


class PortalRequest(StandardMixin, TenantBase):
    """A family's request to correct its records. Nothing changes until a reviewer approves it."""

    __tablename__ = "portal_requests"

    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    family_id: Mapped[int] = mapped_column(ForeignKey("families.id"), nullable=False, index=True)
    member_id: Mapped[int | None] = mapped_column(ForeignKey("members.id"), index=True)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    # Requested values (field → new value) and, for comparison, the values at submission time.
    changes: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    previous: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    note: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(15), nullable=False, default="PENDING", index=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime())
    decision_note: Mapped[str | None] = mapped_column(Text)
    applied_member_id: Mapped[int | None] = mapped_column(ForeignKey("members.id"))
