"""Member portal services: family accounts, a family's organisations, correction requests.

Family accounts are ordinary ``users`` rows with ``account_type = FAMILY`` and ``family_id`` set, so they
share password hashing, lockout, idle timeout, password reset, sessions and audit with staff logins.
``app.modules.identity.deps`` keeps them out of every non-portal endpoint. Individual member logins
(``account_type = MEMBER`` + ``member_id``) can be added later on the same footing.

Correction requests never change records directly: they go through the workflow engine
(entity type ``PORTAL_REQUEST``, default reviewer the Parish Secretary) and are applied by the
``on_approved`` handler, inside the approval transaction and with an audit trail.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field, ValidationError
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.common.audit import record_audit
from app.common.sequences import next_code
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.core.security import generate_token
from app.db.base import utcnow
from app.db.tenant import TenantDescriptor
from app.modules.identity.models import User
from app.modules.identity.service import create_user, revoke_all_sessions
from app.modules.people import service as people
from app.modules.people.models import Family, Member, OrgUnitMembership
from app.modules.portal.models import PortalRequest
from app.modules.rbac.service import assign_role, role_by_code
from app.modules.workflow import service as wf
from app.modules.workflow.models import WorkflowAction, WorkflowInstance
from app.modules.workflow.registry import WorkflowHandler, register_handler

FAMILY = "FAMILY"
ENTITY = "PORTAL_REQUEST"
MODULE = "portal"


# ============================================================================ accounts
def family_account(db: Session, family: Family) -> User | None:
    return db.scalar(select(User).where(User.family_id == family.id, User.is_deleted.is_(False)))


def temporary_password() -> str:
    """Readable one-time password for the printed portal slip (changed at first sign-in)."""
    alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
    raw = generate_token(16)
    letters = "".join(alphabet[ord(c) % len(alphabet)] for c in raw)[:8]
    return f"{letters[:4]}-{letters[4:]}-{ord(raw[0]) % 90 + 10}"


def enable_account(db: Session, family: Family, actor: int) -> tuple[User, str]:
    """Create the family's portal login, or re-activate it with a new password. Returns that password."""
    password = temporary_password()
    user = family_account(db, family)
    if user is None:
        if db.scalar(select(User.id).where(User.username == family.code.lower())) is not None:
            raise Conflict("A user with this family code as username already exists", code="USERNAME_EXISTS")
        user = create_user(
            db,
            username=family.code,
            full_name=f"{family.family_name} family",
            password=password,
            email=None,
            must_change_password=True,
            actor_id=actor,
            enforce_policy=False,
        )
        user.account_type = FAMILY
        user.family_id = family.id
        role = role_by_code(db, "FAMILY_ACCOUNT")
        if role is not None:
            assign_role(db, user, role, assigned_by=actor, remarks="member portal")
    else:
        _set_password(user, password)
        user.is_active = True
        revoke_all_sessions(db, user.id, "portal password reset")
    return user, password


def _set_password(user: User, password: str) -> None:
    from app.core.security import hash_password

    user.password_hash = hash_password(password)
    user.must_change_password = True
    user.password_changed_at = utcnow()
    user.failed_login_count = 0
    user.locked_until = None


def disable_account(db: Session, family: Family) -> User:
    user = family_account(db, family)
    if user is None:
        raise NotFound("This family has no portal account")
    user.is_active = False
    revoke_all_sessions(db, user.id, "portal access disabled")
    return user


# ============================================================================ a family's organisations
def family_unit_ids(db: Session, family_id: int) -> set[int]:
    """The family's Anbiyam and every organisation the family or one of its members currently belongs to."""
    fam = db.get(Family, family_id)
    if fam is None:
        return set()
    member_ids = [m.id for m in fam.members]
    units = set(
        db.scalars(
            select(OrgUnitMembership.org_unit_id).where(
                OrgUnitMembership.left_on.is_(None),
                or_(
                    OrgUnitMembership.family_id == fam.id,
                    OrgUnitMembership.member_id.in_(member_ids or [-1]),
                ),
            )
        )
    )
    if fam.anbiyam_id:
        units.add(fam.anbiyam_id)
    return units


# ============================================================================ correction requests
FAMILY_EDITABLE = ("phone", "email", "address_line1", "address_line2", "city", "state", "postal_code")
MEMBER_EDITABLE = (
    "first_name",
    "last_name",
    "name_local",
    "phone",
    "email",
    "education",
    "occupation",
    "marital_status",
    "date_of_birth",
)
Gender = Literal["M", "F", "O"]
Marital = Literal["SINGLE", "MARRIED", "WIDOWED", "SEPARATED", "RELIGIOUS"]
Relationship = Literal[
    "SPOUSE",
    "SON",
    "DAUGHTER",
    "FATHER",
    "MOTHER",
    "BROTHER",
    "SISTER",
    "GRANDSON",
    "GRANDDAUGHTER",
    "SON_IN_LAW",
    "DAUGHTER_IN_LAW",
    "FATHER_IN_LAW",
    "MOTHER_IN_LAW",
    "GRANDFATHER",
    "GRANDMOTHER",
    "NEPHEW",
    "NIECE",
    "OTHER_RELATIVE",
    "OTHER",
]


class FamilyChange(BaseModel):
    phone: str | None = Field(default=None, max_length=30)
    email: EmailStr | None = None
    address_line1: str | None = Field(default=None, max_length=255)
    address_line2: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, max_length=100)
    state: str | None = Field(default=None, max_length=100)
    postal_code: str | None = Field(default=None, max_length=20)


class MemberChange(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)
    name_local: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=30)
    email: EmailStr | None = None
    education: str | None = Field(default=None, max_length=200)
    occupation: str | None = Field(default=None, max_length=200)
    marital_status: Marital | None = None
    date_of_birth: date | None = None


class NewMember(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str | None = Field(default=None, max_length=100)
    gender: Gender
    date_of_birth: date | None = None
    relationship_to_head: Relationship = "OTHER"


def _clean(model: type[BaseModel], changes: dict[str, Any], *, partial: bool) -> dict[str, Any]:
    try:
        obj = model.model_validate(changes)
    except ValidationError as exc:
        raise ValidationFailed(
            details=[{"field": ".".join(str(x) for x in e["loc"]), "message": e["msg"]} for e in exc.errors()]
        ) from exc
    data = obj.model_dump(exclude_unset=partial, mode="json")
    unknown = set(changes) - set(model.model_fields)
    if unknown:
        raise ValidationFailed(
            details=[{"field": f, "message": "Cannot be changed from the portal"} for f in unknown]
        )
    return data


def _jsonable(v: Any) -> Any:
    return v.isoformat() if isinstance(v, date | datetime) else v


def create_request(
    db: Session,
    tenant: TenantDescriptor,
    family: Family,
    user: User,
    *,
    kind: str,
    member: Member | None,
    changes: dict[str, Any],
    note: str | None,
    allow_dob: bool,
) -> PortalRequest:
    if kind == "UPDATE_FAMILY":
        data = _clean(FamilyChange, changes, partial=True)
        previous = {k: _jsonable(getattr(family, k)) for k in data}
    elif kind == "UPDATE_MEMBER":
        if member is None or member.family_id != family.id:
            raise NotFound("Member not found")
        if "date_of_birth" in changes and not allow_dob:
            raise ValidationFailed(
                details=[{"field": "date_of_birth", "message": "Cannot be changed from the portal"}]
            )
        data = _clean(MemberChange, changes, partial=True)
        previous = {k: _jsonable(getattr(member, k)) for k in data}
    elif kind == "ADD_MEMBER":
        data = _clean(NewMember, changes, partial=False)
        previous = {}
        member = None
    elif kind == "OTHER":
        data, previous = {}, {}
        if not (note and note.strip()):
            raise ValidationFailed(
                details=[{"field": "note", "message": "Describe what should be corrected"}]
            )
    else:
        raise ValidationFailed(details=[{"field": "kind", "message": "Unknown request type"}])
    data = {k: v for k, v in data.items() if previous.get(k) != v}
    if kind in ("UPDATE_FAMILY", "UPDATE_MEMBER") and not data:
        raise ValidationFailed("Nothing was changed", code="NO_CHANGES")
    dob = data.get("date_of_birth")
    if dob and date.fromisoformat(dob) > date.today():
        raise ValidationFailed(details=[{"field": "date_of_birth", "message": "Cannot be in the future"}])
    req = PortalRequest(
        code=next_code(db, "PORTAL_REQUEST"),
        family_id=family.id,
        member_id=member.id if member else None,
        kind=kind,
        changes=data,
        previous=previous,
        note=(note or "").strip() or None,
        status="PENDING",
        created_by=user.id,
    )
    db.add(req)
    db.flush()
    wf.submit(
        db,
        tenant,
        entity_type=ENTITY,
        entity_id=req.public_id,
        title=f"{family.family_name} ({family.code}) – {request_label(req, member)}",
        actor_id=user.id,
        org_unit_id=family.anbiyam_id,
        context={"category": kind},
        link=f"/portal-requests/{req.public_id}",
        comment=req.note,
    )
    record_audit(
        db,
        action="SUBMITTED",
        module=MODULE,
        user_id=user.id,
        entity_type="portal_request",
        entity_id=req.code,
        new={"kind": kind, "changes": data},
    )
    return req


def request_label(req: PortalRequest, member: Member | None = None) -> str:
    if req.kind == "UPDATE_FAMILY":
        return "family details"
    if req.kind == "UPDATE_MEMBER":
        return f"details of {member.full_name}" if member else "member details"
    if req.kind == "ADD_MEMBER":
        return f"new member {req.changes.get('first_name', '')}".strip()
    return "other correction"


def withdraw_request(db: Session, tenant: TenantDescriptor, req: PortalRequest, user: User) -> None:
    if req.status not in ("PENDING", "RETURNED"):
        raise Conflict("This request has already been decided", code="INVALID_STATE")
    inst = wf.active_instance(db, ENTITY, req.public_id)
    if inst is not None:
        wf.withdraw(db, tenant, inst, user.id, "Withdrawn by the family")
    req.status = "WITHDRAWN"
    req.decided_at = utcnow()


# ---------------------------------------------------------------------------- workflow handler
def _req(db: Session, inst: WorkflowInstance) -> PortalRequest:
    req = db.scalar(select(PortalRequest).where(PortalRequest.public_id == inst.entity_id))
    if req is None:
        raise NotFound("Request not found")
    return req


def _last_comment(db: Session, inst: WorkflowInstance) -> tuple[str | None, int | None]:
    db.flush()
    act = db.scalar(
        select(WorkflowAction)
        .where(WorkflowAction.instance_id == inst.id, WorkflowAction.actor_id.is_not(None))
        .order_by(WorkflowAction.id.desc())
    )
    return (act.comment, act.actor_id) if act else (None, None)


def apply_request(db: Session, req: PortalRequest, actor: int | None) -> None:
    """Write an approved request into the official records (re-validated against today's data)."""
    family = db.get(Family, req.family_id)
    if family is None:
        raise NotFound("Family not found")
    if req.kind == "UPDATE_FAMILY":
        data = FamilyChange.model_validate(req.changes).model_dump(exclude_unset=True)
        people.update_family(family, data)
        people.event(db, family, "CORRECTED", actor=actor, request=req.code, fields=sorted(data))
    elif req.kind == "UPDATE_MEMBER":
        member = db.get(Member, req.member_id) if req.member_id else None
        if member is None or member.is_deleted or member.family_id != family.id:
            raise Conflict("The member is no longer in this family", code="INVALID_STATE")
        data = MemberChange.model_validate(req.changes).model_dump(exclude_unset=True)
        people.apply_member_data(member, data)
        people.event(
            db, family, "CORRECTED", actor=actor, member=member, request=req.code, fields=sorted(data)
        )
    elif req.kind == "ADD_MEMBER":
        data = NewMember.model_validate(req.changes).model_dump()
        member = people.add_member(db, family, data, actor=actor)
        req.applied_member_id = member.id
        people.event(db, family, "MEMBER_ADDED", actor=actor, member=member, request=req.code)
    record_audit(
        db,
        action="APPLIED",
        module=MODULE,
        user_id=actor,
        entity_type="portal_request",
        entity_id=req.code,
        old=req.previous or None,
        new=req.changes or None,
    )


def _decided(db: Session, inst: WorkflowInstance, status: str) -> None:
    req = _req(db, inst)
    comment, actor = _last_comment(db, inst)
    if status == "APPROVED":
        apply_request(db, req, actor)
    req.status = status
    req.decided_at = utcnow()
    req.decision_note = comment
    tenant: TenantDescriptor | None = db.info.get("tenant")
    if tenant is not None:
        from app.modules.notifications.service import emit

        emit(
            db,
            tenant,
            "portal.request_decided",
            [req.created_by] if req.created_by else [],
            {"code": req.code, "status": status.lower(), "note": comment or ""},
            link="/portal/requests",
            entity_type="portal_request",
            entity_id=req.public_id,
        )


register_handler(
    ENTITY,
    WorkflowHandler(
        on_approved=lambda db, inst: _decided(db, inst, "APPROVED"),
        on_rejected=lambda db, inst: _decided(db, inst, "REJECTED"),
        on_rework=lambda db, inst: _decided(db, inst, "RETURNED"),
    ),
)
