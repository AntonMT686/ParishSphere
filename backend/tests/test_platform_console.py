"""Super admin console: parish creation with a first admin, admin password help, audited support access."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.common.ratelimit import counter
from app.db.tenant import tenant_session_scope
from app.modules.rbac.service import count_active_admins
from app.tenancy.resolver import resolve_tenant
from tests.conftest import auth

HOST = {"Host": "stpaul.parishsphere.test"}
OTHER = {"Host": "stlukes.parishsphere.test"}


@pytest.fixture(autouse=True)
def _isolate() -> Iterator[None]:
    counter().reset()
    yield


@pytest.fixture(scope="module")
def parishes(app: Any) -> dict[str, Any]:
    client = TestClient(app)
    r = client.post(
        "/api/v1/platform/auth/login", json={"email": "root@parishsphere.org", "password": "Sup3r-secret!"}
    )
    h = auth(r.json()["access_token"])
    out: dict[str, Any] = {"h": h}
    for code, sub in (("STPAUL", "stpaul"), ("STLUKES", "stlukes")):
        r = client.post(
            "/api/v1/platform/parishes",
            json={
                "diocese_code": "CHN",
                "code": code,
                "name": f"{code.title()} Church",
                "subdomain": sub,
                "admin_username": "office",
                "admin_full_name": "Parish Office",
            },
            headers=h,
        )
        assert r.status_code == 201, r.text
        out[code] = r.json()
    return out


def test_parish_created_with_temporary_admin_password(client: TestClient, parishes: dict) -> None:
    p, h = parishes["STPAUL"], parishes["h"]
    temp = p["admin_temporary_password"]
    assert p["admin_username"] == "office" and temp and p["status"] in ("ACTIVE", "TRIAL")
    r = client.post("/api/v1/auth/login", json={"username": "office", "password": temp}, headers=HOST)
    assert r.status_code == 200 and r.json()["user"]["must_change_password"] is True
    # The temporary password is never shown again.
    assert (
        client.get(f"/api/v1/platform/parishes/{p['id']}", headers=h).json()["admin_temporary_password"]
        is None
    )

    stats = client.get(f"/api/v1/platform/parishes/{p['id']}/stats", headers=h).json()
    assert stats["families"] == 0 and stats["staff_users"] == 1
    admins = client.get(f"/api/v1/platform/parishes/{p['id']}/admins", headers=h).json()
    assert [a["username"] for a in admins] == ["office"]
    ov = client.get("/api/v1/platform/overview", headers=h).json()
    assert ov["parishes"] >= 2 and ov["dioceses"] >= 2


def test_add_admin_and_reset_password(client: TestClient, parishes: dict) -> None:
    p, h = parishes["STLUKES"], parishes["h"]
    r = client.post(
        f"/api/v1/platform/parishes/{p['id']}/admins",
        json={"username": "frluke", "full_name": "Fr. Luke"},
        headers=h,
    )
    assert r.status_code == 201, r.text
    admin, first = r.json()["admin"], r.json()["temporary_password"]
    base = f"/api/v1/platform/parishes/{p['id']}/admins/{admin['id']}/reset-password"
    # No email address: only a temporary password is possible.
    assert client.post(base, json={"method": "EMAIL"}, headers=h).status_code == 422
    r = client.post(base, json={"method": "TEMPORARY"}, headers=h)
    new = r.json()["temporary_password"]
    assert r.status_code == 200 and new and new != first
    bad = client.post("/api/v1/auth/login", json={"username": "frluke", "password": first}, headers=OTHER)
    assert bad.status_code == 401
    ok = client.post("/api/v1/auth/login", json={"username": "frluke", "password": new}, headers=OTHER)
    assert ok.status_code == 200
    # Only administrators can be reset from the console.
    r = client.post(
        f"/api/v1/platform/parishes/{p['id']}/admins/01ARZ3NDEKTSV4RRFFQ69G5FAV/reset-password",
        json={"method": "TEMPORARY"},
        headers=h,
    )
    assert r.status_code == 404
    # The parish's own audit log names the platform admin.
    tok = ok.json()["access_token"]
    logs = client.get("/api/v1/audit-logs?action=PASSWORD_RESET_BY_PLATFORM", headers={**OTHER, **auth(tok)})
    assert logs.status_code == 200 and "Root" in logs.json()["items"][0]["remarks"]


def test_support_session_is_single_use_scoped_audited_and_ends(client: TestClient, parishes: dict) -> None:
    p, h = parishes["STPAUL"], parishes["h"]
    tenant = resolve_tenant(code="STPAUL")
    assert tenant is not None
    with tenant_session_scope(tenant) as db:
        admins_before = count_active_admins(db)

    r = client.post(
        f"/api/v1/platform/parishes/{p['id']}/support",
        json={"reason": "Help with the finance setup", "minutes": 30},
        headers=h,
    )
    assert r.status_code == 201, r.text
    start = r.json()
    assert start["grant"]["state"] == "PENDING"
    assert start["url"].startswith("http://stpaul.") and start["url"].endswith(start["code"])
    code = start["code"]

    # The code only works on the parish it was issued for.
    wrong = client.post("/api/v1/auth/support/exchange", json={"code": code}, headers=OTHER)
    assert wrong.status_code == 401 and wrong.json()["error"]["code"] == "SUPPORT_CODE_INVALID"
    r = client.post("/api/v1/auth/support/exchange", json={"code": code}, headers=HOST)
    assert r.status_code == 200, r.text
    body = r.json()
    me = body["user"]
    assert me["account_type"] == "SUPPORT" and me["support_ends_at"]
    assert me["full_name"] == "Root (platform support)" and "PARISH_ADMIN" in me["roles"]
    # Single use.
    again = client.post("/api/v1/auth/support/exchange", json={"code": code}, headers=HOST)
    assert again.status_code == 401

    th = {**HOST, **auth(body["access_token"])}
    users = client.get("/api/v1/users", headers=th)
    assert users.status_code == 200
    assert me["username"].startswith("support.root.")
    assert all(not u["username"].startswith("support.") for u in users.json()["items"])
    logs = client.get("/api/v1/audit-logs?action=SUPPORT_SESSION_START", headers=th).json()["items"]
    assert logs and "Help with the finance setup" in logs[0]["remarks"]
    # Never counts as an administrator, and cannot sign in with a password.
    with tenant_session_scope(tenant) as db:
        assert count_active_admins(db) == admins_before
    pw = client.post("/api/v1/auth/login", json={"username": me["username"], "password": "x"}, headers=HOST)
    assert pw.status_code == 401

    grants = client.get(f"/api/v1/platform/support?parish={p['id']}", headers=h).json()
    assert grants[0]["state"] == "ACTIVE"
    assert client.get("/api/v1/platform/overview", headers=h).json()["active_support_sessions"] >= 1

    r = client.post(f"/api/v1/platform/support/{start['grant']['id']}/end", headers=h)
    assert r.json()["state"] == "ENDED"
    after = client.get("/api/v1/auth/me", headers=th)
    assert after.status_code == 401 and after.json()["error"]["code"] == "SESSION_REVOKED"

    trail = [a["action"] for a in client.get(f"/api/v1/platform/parishes/{p['id']}/audit", headers=h).json()]
    assert "SUPPORT_ACCESS_GRANTED" in trail and "SUPPORT_ACCESS_ENDED" in trail


def test_support_rules(client: TestClient, parishes: dict) -> None:
    p, h = parishes["STLUKES"], parishes["h"]
    url = f"/api/v1/platform/parishes/{p['id']}/support"
    assert client.post(url, json={"reason": "Too long", "minutes": 121}, headers=h).status_code == 422
    assert client.post(url, json={"reason": "no", "minutes": 30}, headers=h).status_code == 422
    viewer = client.post(
        "/api/v1/platform/auth/login", json={"email": "viewer@parishsphere.org", "password": "Vi3wer-secret!"}
    ).json()["access_token"]
    assert (
        client.post(url, json={"reason": "Diocese help", "minutes": 30}, headers=auth(viewer)).status_code
        == 403
    )

    # A suspended parish cannot be entered.
    s = client.patch(f"/api/v1/platform/parishes/{p['id']}/status", json={"status": "SUSPENDED"}, headers=h)
    assert s.status_code == 200
    r = client.post(url, json={"reason": "Checking data", "minutes": 30}, headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "PARISH_NOT_ACTIVE"
    client.patch(f"/api/v1/platform/parishes/{p['id']}/status", json={"status": "ACTIVE"}, headers=h)
    assert client.post(url, json={"reason": "Checking data", "minutes": 30}, headers=h).status_code == 201

    garbage = client.post("/api/v1/auth/support/exchange", json={"code": "x" * 43}, headers=OTHER)
    assert garbage.status_code == 401


def test_console_token_renewal(client: TestClient, super_token: str) -> None:
    r = client.post("/api/v1/platform/auth/renew", headers=auth(super_token))
    assert r.status_code == 200 and r.json()["access_token"] != super_token
    import jwt

    old = jwt.decode(super_token, options={"verify_signature": False})
    new = jwt.decode(r.json()["access_token"], options={"verify_signature": False})
    assert new["auth_time"] == old["auth_time"]  # renewal never extends the 12-hour limit
    from app.core.security import create_access_token

    stale = create_access_token(
        subject=old["sub"], token_type="platform", extra={"auth_time": old["auth_time"] - 13 * 3600}
    )
    r = client.post("/api/v1/platform/auth/renew", headers=auth(stale))
    assert r.status_code == 401 and r.json()["error"]["code"] == "SESSION_EXPIRED"
