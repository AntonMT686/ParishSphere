"""Platform support sessions: a super admin works inside a parish for a limited time, fully audited.

The platform console creates a :class:`~app.master.models.SupportGrant` with a one-time code. The parish
site exchanges the code (``POST /auth/support/exchange``) for an ordinary parish session:

* the session belongs to a dedicated account per platform user (``account_type = SUPPORT``, username
  ``support.<email name>.<id>``, shown as "<name> (platform support)"), so every change appears in the
  parish's own audit log under that name;
* the account holds the Parish Administrator role but has no usable password, is never offered as a
  reviewer or approver, and never counts as the parish's "last administrator";
* the session ends when the grant expires (at most two hours) or when the super admin ends it.
"""

from __future__ import annotations

import re
from datetime import timedelta

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common.audit import client_ip, record_audit
from app.core.errors import AppError
from app.core.security import generate_token, hash_password, hash_token
from app.db.base import utcnow
from app.db.master import master_session
from app.db.tenant import TenantDescriptor, tenant_session_scope
from app.master.models import PlatformUser, SupportGrant
from app.modules.identity.models import User, UserSession
from app.modules.identity.service import IssuedTokens, _issue_access, _new_refresh, revoke_session

SUPPORT = "SUPPORT"
MODULE = "auth"
CODE_TTL_SECONDS = 120


class SupportCodeInvalid(AppError):
    status_code = 401
    code = "SUPPORT_CODE_INVALID"
    message = "This support link is invalid, already used or expired. Open the parish again from the console."


def new_code() -> tuple[str, str]:
    raw = generate_token(32)
    return raw, hash_token(raw)


def support_username(platform_user: PlatformUser) -> str:
    """Readable in the parish audit log, unique per platform user: ``support.<email name>.<4 id chars>``."""
    local = re.sub(r"[^a-z0-9]+", "-", platform_user.email.split("@")[0].lower()).strip("-")[:20] or "admin"
    return f"support.{local}.{platform_user.public_id[-4:].lower()}"


def _support_user(db: Session, platform_user: PlatformUser) -> User:
    username = support_username(platform_user)
    user = db.scalars(select(User).where(User.username == username)).first()
    name = f"{platform_user.full_name} (platform support)"[:200]
    if user is None:
        user = User(
            username=username,
            full_name=name,
            # Random, never disclosed: password sign-in is refused for SUPPORT accounts anyway.
            password_hash=hash_password(generate_token(32)),
            account_type=SUPPORT,
            must_change_password=False,
        )
        db.add(user)
        db.flush()
    user.full_name = name
    user.is_active = True
    user.is_deleted = False
    user.locked_until = None
    user.last_login_at = utcnow()
    from app.modules.rbac.catalog import ADMIN_ROLE
    from app.modules.rbac.service import active_assignments_stmt, assign_role, role_by_code

    role = role_by_code(db, ADMIN_ROLE)
    if role is not None:
        held = db.scalars(active_assignments_stmt(user.id)).all()
        if not any(a.role_id == role.id and a.org_unit_id is None for a in held):
            assign_role(db, user, role, remarks="platform support access")
    return user


def exchange_code(
    db: Session, tenant: TenantDescriptor, raw_code: str, request: Request | None
) -> IssuedTokens:
    """Turn a one-time support code into a parish session (single use, two-minute window)."""
    now = utcnow()
    with master_session() as ms:
        grant = ms.scalars(select(SupportGrant).where(SupportGrant.code_hash == hash_token(raw_code))).first()
        if (
            grant is None
            or grant.parish_id != tenant.parish_id
            or grant.used_at is not None
            or grant.ended_at is not None
            or grant.code_expires_at <= now
            or grant.expires_at <= now
        ):
            raise SupportCodeInvalid()
        platform_user = grant.platform_user
        if not platform_user.is_active or platform_user.is_deleted or not platform_user.is_super_admin:
            raise SupportCodeInvalid()
        grant.used_at = now
        grant.used_ip = client_ip(request)

        user = _support_user(db, platform_user)
        sess = UserSession(
            user_id=user.id,
            issued_at=now,
            last_activity_at=now,
            expires_at=grant.expires_at,
            ip=client_ip(request),
            user_agent=(request.headers.get("user-agent") or "")[:255] if request else None,
        )
        db.add(sess)
        db.flush()
        refresh = _new_refresh(db, sess)
        access, expires_in = _issue_access(tenant, user, sess)
        record_audit(
            db,
            action="SUPPORT_SESSION_START",
            module=MODULE,
            user_id=user.id,
            request=request,
            entity_type="session",
            entity_id=sess.public_id,
            new={
                "platform_user": platform_user.email,
                "reason": grant.reason,
                "ends_at": grant.expires_at.isoformat(timespec="minutes"),
            },
            remarks=f"Platform support by {platform_user.full_name}: {grant.reason}"[:500],
        )
        grant.tenant_session_id = sess.public_id
        ms.commit()
    return IssuedTokens(access, expires_in, refresh, sess, user)


def end_support_session(tenant: TenantDescriptor, grant: SupportGrant, reason: str) -> None:
    """Revoke the parish session of a grant (from the console). Safe to call more than once."""
    if not grant.tenant_session_id:
        return
    with tenant_session_scope(tenant) as db:
        sess = db.scalars(select(UserSession).where(UserSession.public_id == grant.tenant_session_id)).first()
        if sess is None:
            return
        was_live = sess.revoked_at is None and sess.expires_at > utcnow()
        revoke_session(sess, reason)
        user = sess.user
        others = db.scalars(
            select(UserSession.id).where(
                UserSession.user_id == user.id,
                UserSession.id != sess.id,
                UserSession.revoked_at.is_(None),
                UserSession.expires_at > utcnow(),
            )
        ).first()
        if others is None:
            user.is_active = False  # dormant until the next support grant
        if was_live:
            record_audit(
                db,
                action="SUPPORT_SESSION_END",
                module=MODULE,
                user_id=user.id,
                entity_type="session",
                entity_id=sess.public_id,
                remarks=reason,
            )
        db.commit()


def support_info(user: User, sess: UserSession | None) -> dict[str, object] | None:
    if user.account_type != SUPPORT or sess is None:
        return None
    return {"ends_at": sess.expires_at}


def grant_window(minutes: int) -> tuple[timedelta, timedelta]:
    return timedelta(seconds=CODE_TTL_SECONDS), timedelta(minutes=minutes)
