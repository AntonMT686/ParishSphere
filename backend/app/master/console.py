"""Platform console APIs beyond the basic diocese/parish registry (``/api/v1/platform``).

* overview counts for the console home;
* per-parish facts read from the parish database (families, members, users);
* the parish's administrators: list, add, reset a password (email link or temporary password);
* support access: time-limited, audited sessions of a super admin inside a parish;
* the platform audit trail of a parish.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Query, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import Conflict, NotFound, ValidationFailed
from app.core.security import generate_token, hash_password
from app.db.base import utcnow
from app.db.tenant import TenantDescriptor, tenant_session_scope
from app.master.auth import CurrentPlatformUser, MasterSession, SuperAdmin, allowed_diocese_ids
from app.master.models import Diocese, Parish, ParishStatus, PlatformAuditLog, PlatformUser, SupportGrant
from app.master.router import _audit, _get_parish
from app.tenancy.resolver import descriptor_from_parish

router = APIRouter(prefix="/platform", tags=["platform"])

USABLE = (ParishStatus.ACTIVE, ParishStatus.TRIAL)


# ------------------------------------------------------------------------------ schemas
class OverviewOut(BaseModel):
    dioceses: int
    parishes: int
    by_status: dict[str, int]
    active_support_sessions: int


class ParishStatsOut(BaseModel):
    families: int
    members: int
    staff_users: int
    portal_accounts: int
    last_staff_login_at: datetime | None


class ParishAdminOut(BaseModel):
    id: str
    username: str
    full_name: str
    email: str | None
    is_active: bool
    locked: bool
    must_change_password: bool
    last_login_at: datetime | None


class ParishAdminCreate(BaseModel):
    username: str = Field(min_length=3, max_length=100, pattern=r"^[A-Za-z0-9._-]+$")
    full_name: str = Field(min_length=2, max_length=200)
    email: EmailStr | None = None


class AdminCreatedOut(BaseModel):
    admin: ParishAdminOut
    temporary_password: str | None = Field(
        default=None, description="Shown once when no email was given; the admin must change it at sign-in"
    )


class PasswordResetIn(BaseModel):
    method: str = Field(pattern=r"^(EMAIL|TEMPORARY)$")


class PasswordResetOut(BaseModel):
    method: str
    temporary_password: str | None = None
    message: str


class SupportGrantIn(BaseModel):
    reason: str = Field(min_length=5, max_length=500)
    minutes: int = Field(default=60, ge=15, le=120)


class SupportGrantOut(BaseModel):
    id: str
    parish_id: str
    parish_code: str
    parish_name: str
    platform_user: str
    reason: str
    created_at: datetime
    expires_at: datetime
    used_at: datetime | None
    ended_at: datetime | None
    ended_reason: str | None
    state: str  # PENDING (code not used yet) | ACTIVE | ENDED | EXPIRED


class SupportStartOut(BaseModel):
    grant: SupportGrantOut
    code: str = Field(description="One-time code, valid for two minutes")
    url: str = Field(description="Parish address that signs the super admin in")


class PlatformAuditOut(BaseModel):
    occurred_at: datetime
    action: str
    actor: str | None
    entity_type: str | None
    ip: str | None
    details: dict[str, Any] | None


# ------------------------------------------------------------------------------ helpers
def _tenant(parish: Parish) -> TenantDescriptor:
    if parish.database is None or parish.status in (ParishStatus.PROVISIONING, ParishStatus.FAILED):
        raise Conflict("Parish has not been provisioned", code="INVALID_STATE")
    return descriptor_from_parish(parish)


def _admin_out(u: Any) -> ParishAdminOut:
    return ParishAdminOut(
        id=u.public_id,
        username=u.username,
        full_name=u.full_name,
        email=u.email,
        is_active=u.is_active,
        locked=bool(u.locked_until and u.locked_until > utcnow()),
        must_change_password=u.must_change_password,
        last_login_at=u.last_login_at,
    )


def _admins(db: Session) -> list[Any]:
    from app.modules.identity.models import User
    from app.modules.rbac.catalog import ADMIN_ROLE
    from app.modules.rbac.models import Role, UserRoleAssignment
    from app.modules.rbac.service import assignment_active_clause

    return list(
        db.scalars(
            select(User)
            .join(UserRoleAssignment, UserRoleAssignment.user_id == User.id)
            .join(Role, Role.id == UserRoleAssignment.role_id)
            .where(
                Role.code == ADMIN_ROLE,
                UserRoleAssignment.org_unit_id.is_(None),
                assignment_active_clause(),
                User.account_type == "STAFF",
                User.is_deleted.is_(False),
            )
            .order_by(User.username)
            .distinct()
        )
    )


def _grant_state(g: SupportGrant) -> str:
    now = utcnow()
    if g.ended_at is not None:
        return "ENDED"
    if g.expires_at <= now:
        return "EXPIRED"
    if g.used_at is None:
        return "EXPIRED" if g.code_expires_at <= now else "PENDING"
    return "ACTIVE"


def _grant_out(g: SupportGrant) -> SupportGrantOut:
    return SupportGrantOut(
        id=g.public_id,
        parish_id=g.parish.public_id,
        parish_code=g.parish.code,
        parish_name=g.parish.name,
        platform_user=g.platform_user.full_name,
        reason=g.reason,
        created_at=g.created_at,
        expires_at=g.expires_at,
        used_at=g.used_at,
        ended_at=g.ended_at,
        ended_reason=g.ended_reason,
        state=_grant_state(g),
    )


def _tenant_audit(
    db: Session, request: Request, actor: PlatformUser, action: str, user: Any, remarks: str
) -> None:
    from app.common.audit import record_audit

    record_audit(
        db,
        action=action,
        module="users",
        request=request,
        entity_type="user",
        entity_id=user.public_id,
        remarks=f"{remarks} – by platform admin {actor.full_name}"[:500],
    )


# ------------------------------------------------------------------------------ overview
@router.get("/overview", response_model=OverviewOut)
def overview(session: MasterSession, user: CurrentPlatformUser) -> OverviewOut:
    allowed = allowed_diocese_ids(session, user)
    parishes = select(Parish.status, func.count()).where(Parish.is_deleted.is_(False))
    dioceses = select(func.count()).select_from(Diocese).where(Diocese.is_deleted.is_(False))
    if allowed is not None:
        parishes = parishes.where(Parish.diocese_id.in_(allowed or {-1}))
        dioceses = dioceses.where(Diocese.id.in_(allowed or {-1}))
    by_status = {s: n for s, n in session.execute(parishes.group_by(Parish.status))}
    now = utcnow()
    live = session.scalar(
        select(func.count())
        .select_from(SupportGrant)
        .where(
            SupportGrant.ended_at.is_(None), SupportGrant.expires_at > now, SupportGrant.used_at.is_not(None)
        )
    )
    return OverviewOut(
        dioceses=session.scalar(dioceses) or 0,
        parishes=sum(by_status.values()),
        by_status=by_status,
        active_support_sessions=(live or 0) if user.is_super_admin else 0,
    )


# ------------------------------------------------------------------------------ parish facts
@router.get("/parishes/{parish_id}/stats", response_model=ParishStatsOut)
def parish_stats(parish_id: str, session: MasterSession, user: CurrentPlatformUser) -> ParishStatsOut:
    from app.modules.identity.models import User
    from app.modules.people.models import Family, Member

    tenant = _tenant(_get_parish(session, parish_id, user))
    with tenant_session_scope(tenant) as db:

        def count(model: Any, *where: Any) -> int:
            return db.scalar(select(func.count()).select_from(model).where(*where)) or 0

        return ParishStatsOut(
            families=count(Family, Family.is_deleted.is_(False)),
            members=count(Member, Member.is_deleted.is_(False)),
            staff_users=count(User, User.is_deleted.is_(False), User.account_type == "STAFF"),
            portal_accounts=count(User, User.is_deleted.is_(False), User.account_type == "FAMILY"),
            last_staff_login_at=db.scalar(
                select(func.max(User.last_login_at)).where(User.account_type == "STAFF")
            ),
        )


# ------------------------------------------------------------------------------ administrators
@router.get("/parishes/{parish_id}/admins", response_model=list[ParishAdminOut])
def list_admins(parish_id: str, session: MasterSession, user: SuperAdmin) -> list[ParishAdminOut]:
    tenant = _tenant(_get_parish(session, parish_id, user))
    with tenant_session_scope(tenant) as db:
        return [_admin_out(u) for u in _admins(db)]


@router.post(
    "/parishes/{parish_id}/admins", response_model=AdminCreatedOut, status_code=status.HTTP_201_CREATED
)
def add_admin(
    parish_id: str, body: ParishAdminCreate, session: MasterSession, user: SuperAdmin, request: Request
) -> AdminCreatedOut:
    from app.modules.identity.service import create_initial_admin

    parish = _get_parish(session, parish_id, user)
    tenant = _tenant(parish)
    with tenant_session_scope(tenant) as db:
        admin, temp = create_initial_admin(
            db,
            tenant,
            username=body.username,
            full_name=body.full_name,
            email=str(body.email) if body.email else None,
        )
        _tenant_audit(db, request, user, "ADMIN_ADDED", admin, "Parish administrator added")
        db.commit()
        out = _admin_out(admin)
    _audit(
        session,
        request,
        user.id,
        "ADMIN_ADDED",
        "parish",
        parish.public_id,
        new={"username": out.username, "email": out.email},
        parish_id=parish.id,
    )
    return AdminCreatedOut(admin=out, temporary_password=temp)


@router.post("/parishes/{parish_id}/admins/{admin_id}/reset-password", response_model=PasswordResetOut)
def reset_admin_password(
    parish_id: str,
    admin_id: str,
    body: PasswordResetIn,
    session: MasterSession,
    user: SuperAdmin,
    request: Request,
) -> PasswordResetOut:
    """Help a parish administrator who is locked out. Only administrators can be reset from here."""
    from app.modules.identity.service import revoke_all_sessions, send_reset_link

    parish = _get_parish(session, parish_id, user)
    tenant = _tenant(parish)
    temp: str | None = None
    with tenant_session_scope(tenant) as db:
        admin = next((u for u in _admins(db) if u.public_id == admin_id), None)
        if admin is None:
            raise NotFound()
        admin.failed_login_count = 0
        admin.locked_until = None
        if body.method == "EMAIL":
            if not admin.email:
                raise ValidationFailed(
                    "This administrator has no email address – use a temporary password",
                    details=[{"field": "method", "message": "No email address"}],
                )
            send_reset_link(db, tenant, admin, request)
            message = f"A reset link was emailed to {admin.email}."
        else:
            temp = generate_token(9) + "-Aa1"
            admin.password_hash = hash_password(temp)
            admin.must_change_password = True
            admin.password_changed_at = utcnow()
            revoke_all_sessions(db, admin.id, "PASSWORD_RESET")
            message = "Temporary password set. Give it to the administrator; they must change it at sign-in."
        _tenant_audit(
            db, request, user, "PASSWORD_RESET_BY_PLATFORM", admin, f"Password reset ({body.method.lower()})"
        )
        db.commit()
        username = admin.username
    _audit(
        session,
        request,
        user.id,
        "ADMIN_PASSWORD_RESET",
        "parish",
        parish.public_id,
        new={"username": username, "method": body.method},
        parish_id=parish.id,
    )
    return PasswordResetOut(method=body.method, temporary_password=temp, message=message)


# ------------------------------------------------------------------------------ support access
@router.post(
    "/parishes/{parish_id}/support", response_model=SupportStartOut, status_code=status.HTTP_201_CREATED
)
def start_support(
    parish_id: str, body: SupportGrantIn, session: MasterSession, user: SuperAdmin, request: Request
) -> SupportStartOut:
    from app.modules.identity.support import grant_window, new_code

    parish = _get_parish(session, parish_id, user)
    _tenant(parish)
    if parish.status not in USABLE:
        raise Conflict("The parish is not active", code="PARISH_NOT_ACTIVE")
    raw, digest = new_code()
    code_ttl, ttl = grant_window(body.minutes)
    now = utcnow()
    grant = SupportGrant(
        platform_user_id=user.id,
        parish_id=parish.id,
        reason=body.reason.strip(),
        code_hash=digest,
        code_expires_at=now + code_ttl,
        created_at=now,
        expires_at=now + ttl,
    )
    session.add(grant)
    session.flush()
    _audit(
        session,
        request,
        user.id,
        "SUPPORT_ACCESS_GRANTED",
        "support_grant",
        grant.public_id,
        new={"reason": grant.reason, "minutes": body.minutes},
        parish_id=parish.id,
    )
    session.refresh(grant)
    base = get_settings().app_url_template.format(subdomain=parish.subdomain).rstrip("/")
    return SupportStartOut(grant=_grant_out(grant), code=raw, url=f"{base}/support#code={raw}")


@router.get("/support", response_model=list[SupportGrantOut])
def list_support(
    session: MasterSession,
    user: SuperAdmin,
    parish: Annotated[str | None, Query(description="Parish public id")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[SupportGrantOut]:
    stmt = (
        select(SupportGrant).join(SupportGrant.parish).order_by(SupportGrant.created_at.desc()).limit(limit)
    )
    if parish:
        stmt = stmt.where(Parish.public_id == parish)
    return [_grant_out(g) for g in session.scalars(stmt)]


@router.post("/support/{grant_id}/end", response_model=SupportGrantOut)
def end_support(grant_id: str, session: MasterSession, user: SuperAdmin, request: Request) -> SupportGrantOut:
    from app.modules.identity.support import end_support_session

    grant = session.scalars(select(SupportGrant).where(SupportGrant.public_id == grant_id)).first()
    if grant is None:
        raise NotFound()
    if grant.ended_at is None:
        grant.ended_at = utcnow()
        grant.ended_reason = "ENDED_BY_PLATFORM"
        _audit(
            session,
            request,
            user.id,
            "SUPPORT_ACCESS_ENDED",
            "support_grant",
            grant.public_id,
            parish_id=grant.parish_id,
        )
        session.flush()
        if grant.parish.database is not None:
            end_support_session(descriptor_from_parish(grant.parish), grant, "ENDED_BY_PLATFORM")
    return _grant_out(grant)


# ------------------------------------------------------------------------------ audit trail
@router.get("/parishes/{parish_id}/audit", response_model=list[PlatformAuditOut])
def parish_audit(
    parish_id: str,
    session: MasterSession,
    user: CurrentPlatformUser,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[PlatformAuditOut]:
    parish = _get_parish(session, parish_id, user)
    rows = session.execute(
        select(PlatformAuditLog, PlatformUser.full_name)
        .outerjoin(PlatformUser, PlatformUser.id == PlatformAuditLog.actor_id)
        .where(PlatformAuditLog.parish_id == parish.id)
        .order_by(PlatformAuditLog.occurred_at.desc(), PlatformAuditLog.id.desc())
        .limit(limit)
    ).all()
    return [
        PlatformAuditOut(
            occurred_at=a.occurred_at,
            action=a.action,
            actor=name,
            entity_type=a.entity_type,
            ip=a.ip,
            details=a.new_values or a.old_values,
        )
        for a, name in rows
    ]
