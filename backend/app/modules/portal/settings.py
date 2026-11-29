"""Parish-configurable member-portal options (stored in ``parish_profile.portal_settings``)."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.modules.parish.models import ParishProfile


class PortalSettings(BaseModel):
    """What families see and may do in the portal. Confidential data is off unless the parish opts in."""

    enabled: bool = Field(default=True, description="Families can sign in to the portal")
    show_member_dob: bool = Field(default=True, description="Dates of birth of the family's members")
    show_member_contacts: bool = Field(default=True, description="Members' phone numbers and email addresses")
    show_sacraments: bool = Field(
        default=False, description="Sacrament dates and places (baptism, communion…)"
    )
    show_donations: bool = Field(default=True, description="The family's donation history and receipts")
    allow_requests: bool = Field(
        default=True, description="Families may request corrections to their records"
    )
    welcome_message: str | None = Field(default=None, max_length=1000)
    welcome_message_local: str | None = Field(default=None, max_length=1000)


def get_portal_settings(db: Session) -> PortalSettings:
    prof = db.get(ParishProfile, 1)
    return PortalSettings(**((prof.portal_settings or {}) if prof else {}))


def save_portal_settings(db: Session, data: dict[str, Any], actor: int | None) -> PortalSettings:
    prof = db.get(ParishProfile, 1)
    merged = PortalSettings(**{**((prof.portal_settings or {}) if prof else {}), **data})
    if prof is not None:
        prof.portal_settings = merged.model_dump()
        prof.updated_by = actor
    return merged
