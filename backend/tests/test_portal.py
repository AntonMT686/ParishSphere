"""Member portal (T17): family accounts, portal-only access, visibility, donations, correction requests."""

from __future__ import annotations

from collections.abc import Iterator
from datetime import date, datetime, timedelta
from itertools import count
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.common.ratelimit import counter
from app.db.tenant import TenantDescriptor, tenant_session_scope
from app.modules.finance.models import FinCategory
from app.modules.identity.models import User
from app.modules.identity.service import create_user
from app.modules.notices.models import Notice
from app.modules.notifications.models import Notification
from app.modules.org_units.models import OrgUnit
from app.modules.people.models import Family, FamilyEvent, Member
from app.modules.rbac.service import assign_role, role_by_code
from tests.conftest import auth, make_org_unit

HOST = {"Host": "ptl.parishsphere.test"}
PW = "Gl0ria-in-Excelsis"
TODAY = date.today()
_n = count(1)
_phone = count(9842000001)
_WORLD: dict[str, Any] = {}


@pytest.fixture(scope="module")
def tenant(master_db: None) -> TenantDescriptor:
    from app.db.master import master_session
    from app.tenancy.provisioning import ParishRegistration, provision_parish, register_parish

    with master_session() as s:
        register_parish(s, ParishRegistration(diocese_code="CHN", code="PTL", name="Our Lady of Lourdes"))
        s.commit()
    return provision_parish("PTL")


@pytest.fixture(autouse=True)
def _isolate() -> Iterator[None]:
    counter().reset()
    yield


def make_user(tenant: TenantDescriptor, *roles: str) -> User:
    username = f"p{next(_n)}"
    with tenant_session_scope(tenant) as s:
        u = create_user(
            s, username=username, full_name=f"Person {username}", password=PW, must_change_password=False
        )
        for code in roles:
            r = role_by_code(s, code)
            assert r
            assign_role(s, u, r)
        s.flush()
        s.expunge(u)
    return u


def login(client: TestClient, username: str, password: str = PW) -> dict[str, str]:
    r = client.post("/api/v1/auth/login", json={"username": username, "password": password}, headers=HOST)
    assert r.status_code == 200, r.text
    return {**HOST, **auth(r.json()["access_token"])}


def pid(tenant: TenantDescriptor, unit: int) -> str:
    with tenant_session_scope(tenant) as s:
        return s.get(OrgUnit, unit).public_id  # type: ignore[union-attr]


def approve_all(client: TestClient, *users: User) -> None:
    for u in users:
        h = login(client, u.username)
        for t in client.get("/api/v1/workflow/tasks?size=100", headers=h).json()["items"]:
            r = client.post(f"/api/v1/workflow/tasks/{t['id']}/act", json={"action": "APPROVE"}, headers=h)
            assert r.status_code == 200, r.text


def decide(client: TestClient, user: User, action: str, comment: str) -> None:
    h = login(client, user.username)
    for t in client.get("/api/v1/workflow/tasks?size=100", headers=h).json()["items"]:
        r = client.post(
            f"/api/v1/workflow/tasks/{t['id']}/act", json={"action": action, "comment": comment}, headers=h
        )
        assert r.status_code == 200, r.text


def notice(tenant: TenantDescriptor, title: str, units: list[int] | None = None) -> None:
    with tenant_session_scope(tenant) as s:
        s.add(
            Notice(
                code=f"NTC-T-{next(_n)}",
                category="WEEKLY",
                title=title,
                body=f"{title} body",
                audience={"all": True} if units is None else {"all": False, "org_units": units},
                publish_at=datetime.now() - timedelta(hours=1),
                status="PUBLISHED",
                published_at=datetime.now() - timedelta(hours=1),
            )
        )


@pytest.fixture
def world(client: TestClient, tenant: TenantDescriptor) -> dict[str, Any]:
    if _WORLD:
        return _WORLD
    anb, other, youth = (
        make_org_unit(tenant, "ANBIYAM", "St. Jude Anbiyam"),
        make_org_unit(tenant, "ANBIYAM", "St. Paul Anbiyam"),
        make_org_unit(tenant, "SOCIETY", "Youth Society"),
    )
    staff = {
        "secretary": make_user(tenant, "PARISH_SECRETARY"),
        "treasurer": make_user(tenant, "PARISH_TREASURER"),
        "priest": make_user(tenant, "PARISH_PRIEST"),
        "member": make_user(tenant, "GENERAL_MEMBER"),
    }
    hs = login(client, staff["secretary"].username)

    def register(name: str, unit: int, members: list[tuple[str, str, str, int]]) -> dict:
        body = {
            "family_name": name,
            "phone": f"+91 {next(_phone)}",
            "address_line1": "1 Grotto Road",
            "city": "Chennai",
            "anbiyam_id": pid(tenant, unit),
            "members": [
                {
                    "first_name": f,
                    "gender": g,
                    "relationship_to_head": rel,
                    "date_of_birth": str(TODAY.replace(year=TODAY.year - a) - timedelta(days=3)),
                    "baptism_date": str(TODAY.replace(year=TODAY.year - a) + timedelta(days=30)),
                    "phone": f"98{next(_phone)}",
                }
                for f, g, rel, a in members
            ],
        }
        r = client.post("/api/v1/families", json=body, headers=hs)
        assert r.status_code == 201, r.text
        return r.json()  # type: ignore[no-any-return]

    fam = register(
        "Michael", anb, [("Joseph", "M", "HEAD", 50), ("Leena", "F", "SPOUSE", 46), ("Ryan", "M", "SON", 19)]
    )
    stranger = register("Xavier", other, [("Paul", "M", "HEAD", 40)])
    ryan = next(m for m in fam["members"] if m["first_name"] == "Ryan")
    r = client.post(
        f"/api/v1/org-units/{pid(tenant, youth)}/memberships",
        json={"member_id": ryan["id"]},
        headers=login(client, staff["priest"].username),
    )
    assert r.status_code == 201, r.text
    _WORLD.update(
        staff=staff, family=fam, stranger=stranger, units={"anb": anb, "other": other, "youth": youth}
    )
    return _WORLD


def enable(client: TestClient, world: dict, family: dict | None = None) -> tuple[str, str]:
    hs = login(client, world["staff"]["secretary"].username)
    fam = family or world["family"]
    r = client.post(f"/api/v1/families/{fam['id']}/portal-account", headers=hs)
    assert r.status_code == 200, r.text
    return r.json()["username"], r.json()["temporary_password"]


def family_login(client: TestClient, world: dict) -> dict[str, str]:
    if "fh" not in world:
        user, temp = enable(client, world)
        h = login(client, user, temp)
        me = client.get("/api/v1/auth/me", headers=h).json()
        assert me["account_type"] == "FAMILY" and me["must_change_password"] and me["permissions"] == []
        r = client.post(
            "/api/v1/auth/password/change",
            json={"current_password": temp, "new_password": "Our-Lady-2026!"},
            headers=h,
        )
        assert r.status_code == 200, r.text
        world["fh"] = login(client, world["family"]["code"].lower(), "Our-Lady-2026!")
    return world["fh"]  # type: ignore[no-any-return]


def test_family_account_and_portal_only_access(client: TestClient, world: dict) -> None:
    hs = login(client, world["staff"]["secretary"].username)
    fam = world["family"]
    assert client.get(f"/api/v1/families/{fam['id']}/portal-account", headers=hs).json()["exists"] is False
    # A parishioner without the permission cannot issue portal logins.
    hm = login(client, world["staff"]["member"].username)
    assert client.post(f"/api/v1/families/{fam['id']}/portal-account", headers=hm).status_code == 403
    fh = family_login(client, world)  # family code as username, temporary password changed at first sign-in
    acct = client.get(f"/api/v1/families/{fam['id']}/portal-account", headers=hs).json()
    assert acct["exists"] and acct["username"] == fam["code"] and not acct["must_change_password"]
    for path in (
        "/families",
        "/dashboard",
        "/search?q=mic",
        "/workflow/tasks",
        "/finance/summary",
        "/reports",
    ):
        r = client.get(f"/api/v1{path}", headers=fh)
        assert r.status_code == 403 and r.json()["error"]["code"] == "PORTAL_ONLY", path
    assert client.get("/api/v1/notifications", headers=fh).status_code == 200
    assert client.get("/api/v1/portal/home", headers=hs).status_code == 403  # staff do not use the portal API
    users = client.get(
        "/api/v1/users?size=100", headers=login(client, world["staff"]["priest"].username)
    ).json()
    assert fam["code"].lower() not in {u["username"] for u in users["items"]}  # not a staff account


def test_home_family_and_visibility(client: TestClient, tenant: TenantDescriptor, world: dict) -> None:
    fh = family_login(client, world)
    u = world["units"]
    notice(tenant, "Parish feast")
    notice(tenant, "St. Jude Anbiyam prayer", [u["anb"]])
    notice(tenant, "Youth retreat", [u["youth"]])  # a member of the family belongs to the Youth Society
    notice(tenant, "St. Paul Anbiyam only", [u["other"]])
    home = client.get("/api/v1/portal/home", headers=fh).json()
    titles = {n["title"] for n in client.get("/api/v1/portal/notices", headers=fh).json()}
    assert {"Parish feast", "St. Jude Anbiyam prayer", "Youth retreat"} <= titles
    assert "St. Paul Anbiyam only" not in titles
    assert home["family_code"] == world["family"]["code"] and home["anbiyam"] == "St. Jude Anbiyam"
    assert home["features"]["allow_requests"] is True
    fam = client.get("/api/v1/portal/family", headers=fh).json()
    head = fam["members"][0]
    assert head["is_head"] and head["date_of_birth"] and head["phone"] and head["sacraments"] is None
    assert [m["organisation"] for m in fam["memberships"]] == ["Youth Society"]
    # The parish decides what families see.
    hp = login(client, world["staff"]["priest"].username)
    settings = client.get("/api/v1/portal-settings", headers=hp).json()
    r = client.put(
        "/api/v1/portal-settings",
        json={
            **settings,
            "show_sacraments": True,
            "show_member_contacts": False,
            "welcome_message": "Welcome!",
        },
        headers=hp,
    )
    assert r.status_code == 200
    fam = client.get("/api/v1/portal/family", headers=fh).json()
    assert fam["members"][0]["sacraments"]["baptism_date"] and fam["members"][0]["phone"] is None
    assert client.get("/api/v1/portal/home", headers=fh).json()["welcome"] == "Welcome!"
    client.put("/api/v1/portal-settings", json={**settings, "enabled": False}, headers=hp)
    assert client.get("/api/v1/portal/home", headers=fh).json()["error"]["code"] == "PORTAL_DISABLED"
    client.put("/api/v1/portal-settings", json=settings, headers=hp)


def test_donations_and_receipts(client: TestClient, tenant: TenantDescriptor, world: dict) -> None:
    fh = family_login(client, world)
    s = world["staff"]
    ht = login(client, s["treasurer"].username)
    with tenant_session_scope(tenant) as db:
        donation = db.scalar(select(FinCategory).where(FinCategory.code == "DONATION")).public_id  # type: ignore[union-attr]
    acc = client.post(
        "/api/v1/finance/accounts",
        json={
            "code": "CASHP",
            "name": "Cash",
            "kind": "CASH",
            "opening_balance": "0",
            "opening_date": str(TODAY - timedelta(days=40)),
        },
        headers=ht,
    ).json()["id"]
    for fam, amount in ((world["family"], "2500"), (world["stranger"], "9000")):
        r = client.post(
            "/api/v1/finance/transactions",
            json={
                "txn_date": str(TODAY),
                "kind": "INCOME",
                "category_id": donation,
                "account_id": acc,
                "amount": amount,
                "description": "Feast donation",
                "family_id": fam["id"],
            },
            headers=ht,
        )
        client.post(f"/api/v1/finance/transactions/{r.json()['id']}/submit", json={}, headers=ht)
    approve_all(client, s["treasurer"], s["priest"])
    d = client.get("/api/v1/portal/donations", headers=fh).json()
    assert [x["amount"] for x in d["items"]] == ["2500.00"] and d["total_fy"] == "2500.00"  # only their own
    pdf = client.get(f"/api/v1/portal/donations/{d['items'][0]['id']}/receipt.pdf", headers=fh)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    other = client.get("/api/v1/portal/donations?x=1", headers=fh)
    assert other.status_code == 200


def test_correction_requests_go_through_approval(
    client: TestClient, tenant: TenantDescriptor, world: dict
) -> None:
    fh = family_login(client, world)
    sec = world["staff"]["secretary"]
    fam = world["family"]
    r = client.post(
        "/api/v1/portal/requests",
        json={"kind": "UPDATE_FAMILY", "changes": {"phone": "+91 99999 00000"}},
        headers=fh,
    )
    assert r.status_code == 201, r.text
    req = r.json()
    assert req["status"] == "PENDING" and req["changes"][0]["new"] == "+91 99999 00000"
    with tenant_session_scope(tenant) as s:  # nothing changes before approval
        assert s.scalar(select(Family.phone).where(Family.public_id == fam["id"])) != "+91 99999 00000"
    # Not allowed: fields outside the portal's list, members of other families, no-op changes.
    bad = client.post(
        "/api/v1/portal/requests", json={"kind": "UPDATE_FAMILY", "changes": {"family_name": "X"}}, headers=fh
    )
    assert bad.status_code == 422
    other_member = world["stranger"]["members"][0]["id"]
    nope = client.post(
        "/api/v1/portal/requests",
        json={"kind": "UPDATE_MEMBER", "member_id": other_member, "changes": {"occupation": "X"}},
        headers=fh,
    )
    assert nope.status_code == 404
    same = client.post(
        "/api/v1/portal/requests", json={"kind": "UPDATE_FAMILY", "changes": {"city": "Chennai"}}, headers=fh
    )
    assert same.status_code == 422 and same.json()["error"]["code"] == "NO_CHANGES"
    # The Parish Secretary reviews it in My Approvals; approving applies the change.
    hs = login(client, sec.username)
    listed = client.get("/api/v1/portal-requests?status=PENDING", headers=hs).json()
    assert [x["code"] for x in listed["items"]] == [req["code"]]
    approve_all(client, sec)
    with tenant_session_scope(tenant) as s:
        f = s.scalar(select(Family).where(Family.public_id == fam["id"]))
        assert f and f.phone == "+91 99999 00000"
        assert (
            s.scalar(
                select(FamilyEvent.event_type)
                .where(FamilyEvent.family_id == f.id)
                .order_by(FamilyEvent.id.desc())
            )
            == "CORRECTED"
        )
        fam_user = s.scalar(select(User).where(User.family_id == f.id))
        assert fam_user and s.scalar(
            select(Notification).where(
                Notification.user_id == fam_user.id, Notification.event_code == "portal.request_decided"
            )
        )
    mine = client.get("/api/v1/portal/requests", headers=fh).json()
    assert mine[0]["status"] == "APPROVED"
    # A new member (e.g. a baby) is added once approved; a rejected request keeps the reviewer's note.
    r = client.post(
        "/api/v1/portal/requests",
        json={
            "kind": "ADD_MEMBER",
            "changes": {
                "first_name": "Angel",
                "gender": "F",
                "relationship_to_head": "DAUGHTER",
                "date_of_birth": str(TODAY - timedelta(days=60)),
            },
        },
        headers=fh,
    )
    assert r.status_code == 201, r.text
    approve_all(client, sec)
    with tenant_session_scope(tenant) as s:
        assert s.scalar(select(Member).where(Member.first_name == "Angel")) is not None
    leena = next(m for m in fam["members"] if m["first_name"] == "Leena")
    r = client.post(
        "/api/v1/portal/requests",
        json={"kind": "UPDATE_MEMBER", "member_id": leena["id"], "changes": {"occupation": "Nurse"}},
        headers=fh,
    )
    decide(client, sec, "REJECT", "Please visit the office with a document.")
    got = next(
        x for x in client.get("/api/v1/portal/requests", headers=fh).json() if x["id"] == r.json()["id"]
    )
    assert got["status"] == "REJECTED" and got["decision_note"] == "Please visit the office with a document."
    # Withdrawn by the family before review.
    r = client.post(
        "/api/v1/portal/requests",
        json={"kind": "OTHER", "note": "Our grandfather passed away last week."},
        headers=fh,
    )
    w = client.post(f"/api/v1/portal/requests/{r.json()['id']}/withdraw", headers=fh)
    assert w.json()["status"] == "WITHDRAWN"
    assert client.get("/api/v1/workflow/tasks", headers=hs).json()["total"] == 0


def test_disable_and_reset(client: TestClient, world: dict) -> None:
    fh = family_login(client, world)
    hs = login(client, world["staff"]["secretary"].username)
    fam = world["family"]
    r = client.post(f"/api/v1/families/{fam['id']}/portal-account/disable", headers=hs)
    assert r.json()["is_active"] is False
    assert client.get("/api/v1/portal/home", headers=fh).status_code == 401  # signed out everywhere
    bad = client.post(
        "/api/v1/auth/login", json={"username": fam["code"], "password": "Our-Lady-2026!"}, headers=HOST
    )
    assert bad.status_code in (401, 403)
    user, temp = enable(client, world)  # re-enable = new temporary password
    assert user == fam["code"] and login(client, user, temp)
    world.pop("fh", None)
