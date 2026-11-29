"""Online donations (T18): gateway checkout, verification, ledger posting, webhooks, refunds, receipts."""

from __future__ import annotations

import json
from collections.abc import Iterator
from datetime import date, timedelta
from itertools import count
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.common.email import OUTBOX
from app.common.ratelimit import counter
from app.core.config import get_settings
from app.db.tenant import TenantDescriptor, tenant_session_scope
from app.modules.core.models import AuditLog
from app.modules.donations.gateway import RazorpayGateway, TestGateway
from app.modules.donations.models import Donation, DonationSettings
from app.modules.finance.models import FinTransaction
from app.modules.identity.models import User
from app.modules.identity.service import create_user
from app.modules.rbac.service import assign_role, role_by_code
from tests.conftest import auth, make_org_unit

HOST = {"Host": "dnt.parishsphere.test"}
PW = "Gl0ria-in-Excelsis"
TODAY = date.today()
_n = count(1)
_WORLD: dict[str, Any] = {}


@pytest.fixture(scope="module")
def tenant(master_db: None) -> TenantDescriptor:
    from app.db.master import master_session
    from app.tenancy.provisioning import ParishRegistration, provision_parish, register_parish

    with master_session() as s:
        register_parish(
            s, ParishRegistration(diocese_code="CHN", code="DNT", name="St. Francis Xavier Church")
        )
        s.commit()
    return provision_parish("DNT")


@pytest.fixture(autouse=True)
def _isolate() -> Iterator[None]:
    counter().reset()
    yield


def make_user(tenant: TenantDescriptor, *roles: str) -> User:
    username = f"d{next(_n)}"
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


@pytest.fixture
def world(client: TestClient, tenant: TenantDescriptor) -> dict[str, Any]:
    if _WORLD:
        return _WORLD
    users = {
        "treasurer": make_user(tenant, "PARISH_TREASURER"),
        "secretary": make_user(tenant, "PARISH_SECRETARY"),
        "member": make_user(tenant, "GENERAL_MEMBER"),
    }
    ht = login(client, users["treasurer"].username)
    acc = client.post(
        "/api/v1/finance/accounts",
        json={
            "code": "BANKD",
            "name": "Donations bank",
            "kind": "BANK",
            "opening_balance": "0",
            "opening_date": str(TODAY - timedelta(days=60)),
        },
        headers=ht,
    ).json()["id"]
    _WORLD.update(users=users, account=acc)
    return _WORLD


def configure(client: TestClient, world: dict, **over: Any) -> dict:
    ht = login(client, world["users"]["treasurer"].username)
    body = {
        "enabled": True,
        "gateway": "TEST",
        "account_id": world["account"],
        "public_enabled": True,
        "allow_anonymous": True,
        "min_amount": "10",
        "max_amount": "100000",
        "receipt_note": "80G: AAATS1234X",
        **over,
    }
    r = client.put("/api/v1/donation-settings", json=body, headers=ht)
    assert r.status_code == 200, r.text
    return r.json()  # type: ignore[no-any-return]


def purpose_id(client: TestClient, code: str = "GENERAL") -> str:
    cfg = client.get("/api/v1/public/donations/config", headers=HOST).json()
    return next(p["id"] for p in cfg["purposes"] if p["code"] == code)


def donate(
    client: TestClient,
    headers: dict[str, str] | None = None,
    path: str = "/api/v1/public/donations",
    **kw: Any,
) -> dict:
    body = {
        "purpose_id": kw.pop("purpose_id", None) or purpose_id(client),
        "amount": "1500",
        "donor_name": "Maria Joseph",
        "donor_email": "maria@example.org",
        "donor_phone": "+91 98400 12345",
        **kw,
    }
    r = client.post(path, json=body, headers=headers or HOST)
    assert r.status_code == 201, r.text
    return r.json()  # type: ignore[no-any-return]


def test_settings_and_permissions(client: TestClient, world: dict) -> None:
    cfg = client.get("/api/v1/public/donations/config", headers=HOST).json()
    assert cfg["available"] is False and cfg["purposes"] == []  # off until the treasurer turns it on
    r = client.post("/api/v1/public/donations", json={"purpose_id": "x", "amount": "100"}, headers=HOST)
    assert r.status_code in (404, 409)
    hs = login(client, world["users"]["secretary"].username)
    assert client.get("/api/v1/donation-settings", headers=hs).status_code == 403  # view only
    assert client.get("/api/v1/donations", headers=hs).status_code == 200
    assert (
        client.get("/api/v1/donations", headers=login(client, world["users"]["member"].username)).status_code
        == 403
    )
    ht = login(client, world["users"]["treasurer"].username)
    bad = client.put(
        "/api/v1/donation-settings",
        json={"enabled": True, "gateway": "RAZORPAY", "account_id": world["account"]},
        headers=ht,
    )
    assert bad.status_code == 422  # Razorpay needs its keys
    out = configure(
        client,
        world,
        gateway="RAZORPAY",
        razorpay_key_id="rzp_test_abc",
        razorpay_key_secret="s3cret",
        razorpay_webhook_secret="wh00k",
    )
    assert out["has_key_secret"] and out["has_webhook_secret"] and "s3cret" not in json.dumps(out)
    assert out["webhook_url"].endswith("/api/v1/public/payments/webhook")
    configure(client, world)  # back to the test gateway, keeping the stored Razorpay secrets
    codes = {
        p["code"] for p in client.get("/api/v1/public/donations/config", headers=HOST).json()["purposes"]
    }
    assert {
        "GENERAL",
        "MAINTENANCE",
        "FESTIVAL",
        "CHARITY",
        "BUILDING",
        "PROJECTS",
    } <= codes and "ANBIYAM" not in codes


def test_public_donation_is_verified_posted_and_receipted(
    client: TestClient, tenant: TenantDescriptor, world: dict
) -> None:
    configure(client, world)
    OUTBOX.clear()
    co = donate(client)
    assert (
        co["gateway"] == "TEST" and co["amount_paise"] == 150000 and co["order_id"].startswith("order_test_")
    )
    status = client.get(
        f"/api/v1/public/donations/{co['donation_id']}?token={co['token']}", headers=HOST
    ).json()
    assert status["status"] == "CREATED" and not status["receipt_available"]
    # The (simulated) checkout returns ids and a signature; the server verifies both before counting it.
    paid = client.post(
        f"/api/v1/public/donations/{co['donation_id']}/test-pay", json={"token": co["token"]}, headers=HOST
    ).json()
    r = client.post(
        f"/api/v1/public/donations/{co['donation_id']}/verify",
        json={**paid, "token": co["token"]},
        headers=HOST,
    )
    assert r.status_code == 200 and r.json()["status"] == "PAID" and r.json()["receipt_available"]
    with tenant_session_scope(tenant) as s:
        d = s.scalar(select(Donation).where(Donation.public_id == co["donation_id"]))
        t = s.get(FinTransaction, d.transaction_id)  # type: ignore[union-attr]
        assert t and t.status == "APPROVED" and t.source == "DONATION" and t.amount == 1500
        assert (
            t.payer_payee == "Maria Joseph"
            and t.reference_no == paid["razorpay_payment_id"]
            and t.payment_method == "UPI"
        )
    pdf = client.get(
        f"/api/v1/public/donations/{co['donation_id']}/receipt.pdf?token={co['token']}", headers=HOST
    )
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    assert (
        client.get(
            f"/api/v1/public/donations/{co['donation_id']}/receipt.pdf?token=wrong", headers=HOST
        ).status_code
        == 404
    )
    assert (
        OUTBOX and "receipt" in OUTBOX[-1].get_content().lower() and OUTBOX[-1]["To"] == "maria@example.org"
    )
    # Verifying again changes nothing (no second ledger entry).
    client.post(
        f"/api/v1/public/donations/{co['donation_id']}/verify",
        json={**paid, "token": co["token"]},
        headers=HOST,
    )
    with tenant_session_scope(tenant) as s:
        assert (
            len(
                s.scalars(
                    select(FinTransaction).where(FinTransaction.reference_no == paid["razorpay_payment_id"])
                ).all()
            )
            == 1
        )
    ht = login(client, world["users"]["treasurer"].username)
    listed = client.get("/api/v1/donations?status=PAID", headers=ht).json()
    assert co["code"] in {x["code"] for x in listed["items"]}


def test_forged_and_failed_payments(client: TestClient, tenant: TenantDescriptor, world: dict) -> None:
    configure(client, world)
    co = donate(client)
    forged = {
        "token": co["token"],
        "razorpay_order_id": co["order_id"],
        "razorpay_payment_id": "pay_test_x_ok_150000",
        "razorpay_signature": "0" * 64,
    }
    r = client.post(f"/api/v1/public/donations/{co['donation_id']}/verify", json=forged, headers=HOST)
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_SIGNATURE"
    with tenant_session_scope(tenant) as s:
        assert s.scalar(
            select(AuditLog).where(
                AuditLog.action == "PAYMENT_SIGNATURE_INVALID", AuditLog.entity_id == co["code"]
            )
        )
    # A payment for another order cannot be replayed onto this one.
    other = donate(client)
    paid_other = client.post(
        f"/api/v1/public/donations/{other['donation_id']}/test-pay",
        json={"token": other["token"]},
        headers=HOST,
    ).json()
    r = client.post(
        f"/api/v1/public/donations/{co['donation_id']}/verify",
        json={**paid_other, "token": co["token"]},
        headers=HOST,
    )
    assert r.status_code == 400
    failed = client.post(
        f"/api/v1/public/donations/{co['donation_id']}/test-pay",
        json={"token": co["token"], "succeed": False},
        headers=HOST,
    ).json()
    r = client.post(
        f"/api/v1/public/donations/{co['donation_id']}/verify",
        json={**failed, "token": co["token"]},
        headers=HOST,
    )
    assert r.json()["status"] == "FAILED" and r.json()["failure_reason"]
    with tenant_session_scope(tenant) as s:
        d = s.scalar(select(Donation).where(Donation.public_id == co["donation_id"]))
        assert d and d.transaction_id is None


def test_limits_and_anonymity(client: TestClient, world: dict) -> None:
    configure(client, world, allow_anonymous=False, min_amount="50")
    pid = purpose_id(client)
    for body, field in (
        ({"amount": "5"}, "amount"),
        ({"is_anonymous": True}, "is_anonymous"),
        ({"donor_name": ""}, "donor_name"),
    ):
        r = client.post(
            "/api/v1/public/donations",
            json={"purpose_id": pid, "amount": "100", "donor_name": "A B", **body},
            headers=HOST,
        )
        assert r.status_code == 422 and r.json()["error"]["details"][0]["field"] == field, body
    configure(client, world)
    co = donate(client, is_anonymous=True, donor_name=None, donor_email=None)
    paid = client.post(
        f"/api/v1/public/donations/{co['donation_id']}/test-pay", json={"token": co["token"]}, headers=HOST
    ).json()
    client.post(
        f"/api/v1/public/donations/{co['donation_id']}/verify",
        json={**paid, "token": co["token"]},
        headers=HOST,
    )
    ht = login(client, world["users"]["treasurer"].username)
    d = client.get(f"/api/v1/donations/{co['donation_id']}", headers=ht).json()
    assert d["donor"] == "Anonymous" and d["transaction_code"]


def test_portal_gift_to_the_familys_anbiyam(
    client: TestClient, tenant: TenantDescriptor, world: dict
) -> None:
    configure(client, world)
    anb = make_org_unit(tenant, "ANBIYAM", "St. Clare Anbiyam")
    hs = login(client, world["users"]["secretary"].username)
    with tenant_session_scope(tenant) as s:
        from app.modules.org_units.models import OrgUnit

        anb_pid = s.get(OrgUnit, anb).public_id  # type: ignore[union-attr]
    fam = client.post(
        "/api/v1/families",
        json={
            "family_name": "Pinto",
            "phone": "+91 98401 55555",
            "address_line1": "2 Beach Road",
            "city": "Chennai",
            "anbiyam_id": anb_pid,
            "members": [{"first_name": "Leo", "gender": "M", "relationship_to_head": "HEAD"}],
        },
        headers=hs,
    ).json()
    temp = client.post(f"/api/v1/families/{fam['id']}/portal-account", headers=hs).json()[
        "temporary_password"
    ]
    fh = login(client, fam["code"], temp)
    cfg = client.get("/api/v1/portal/donate/config", headers=fh).json()
    anbiyam = next(p for p in cfg["purposes"] if p["code"] == "ANBIYAM")
    co = donate(
        client,
        fh,
        "/api/v1/portal/donate",
        purpose_id=anbiyam["id"],
        amount="300",
        donor_name=None,
        donor_email=None,
    )
    paid = client.post(
        f"/api/v1/public/donations/{co['donation_id']}/test-pay", json={"token": co["token"]}, headers=HOST
    ).json()
    client.post(
        f"/api/v1/public/donations/{co['donation_id']}/verify",
        json={**paid, "token": co["token"]},
        headers=HOST,
    )
    with tenant_session_scope(tenant) as s:
        d = s.scalar(select(Donation).where(Donation.public_id == co["donation_id"]))
        t = s.get(FinTransaction, d.transaction_id)  # type: ignore[union-attr]
        assert (
            d
            and d.channel == "PORTAL"
            and d.org_unit_id == anb
            and t
            and t.org_unit_id == anb
            and t.family_id == d.family_id
        )
        assert t.payer_payee == "Pinto family"
    history = client.get("/api/v1/portal/donations", headers=fh).json()
    assert [x["amount"] for x in history["items"]] == ["300.00"]


def _webhook(
    client: TestClient, gw: TestGateway, event: dict, event_id: str, signature: str | None = None
) -> httpx.Response:
    body = json.dumps(event).encode()
    return client.post(
        "/api/v1/public/payments/webhook",
        content=body,
        headers={
            **HOST,
            "Content-Type": "application/json",
            "X-Razorpay-Signature": signature or gw.sign_webhook(body),
            "X-Razorpay-Event-Id": event_id,
        },
    )


def test_webhooks_capture_duplicate_and_refund(
    client: TestClient, tenant: TenantDescriptor, world: dict
) -> None:
    configure(client, world)
    gw = TestGateway("DNT")
    co = donate(client, amount="2000")  # donor paid, then closed the browser before we heard back
    captured = {
        "event": "payment.captured",
        "payload": {
            "payment": {
                "entity": {
                    "id": "pay_test_webhook1_ok_200000",
                    "order_id": co["order_id"],
                    "amount": 200000,
                    "status": "captured",
                    "method": "card",
                }
            }
        },
    }
    assert _webhook(client, gw, captured, "evt_1", signature="bad").status_code == 400
    r = _webhook(client, gw, captured, "evt_1")
    assert r.status_code == 200 and r.json()["status"] == "PAID"
    assert _webhook(client, gw, captured, "evt_1").json()["status"] == "DUPLICATE"
    refund = {
        "event": "refund.processed",
        "payload": {
            "refund": {
                "entity": {
                    "id": "rfnd_1",
                    "payment_id": "pay_test_webhook1_ok_200000",
                    "amount": 50000,
                    "status": "processed",
                }
            }
        },
    }
    assert _webhook(client, gw, refund, "evt_2").json()["status"] == "PAID"  # partial refund
    full = {
        **refund,
        "payload": {
            "refund": {"entity": {**refund["payload"]["refund"]["entity"], "id": "rfnd_2", "amount": 150000}}
        },
    }
    assert _webhook(client, gw, full, "evt_3").json()["status"] == "REFUNDED"
    with tenant_session_scope(tenant) as s:
        d = s.scalar(select(Donation).where(Donation.public_id == co["donation_id"]))
        assert d and d.refunded_amount == 2000 and d.payment_method == "card"
        rows = s.scalars(
            select(FinTransaction).where(FinTransaction.adjusts_transaction_id == d.transaction_id)
        ).all()
        assert sorted(t.amount for t in rows) == [-1500, -500] and all(t.status == "APPROVED" for t in rows)
    ht = login(client, world["users"]["treasurer"].username)
    detail = client.get(f"/api/v1/donations/{co['donation_id']}", headers=ht).json()
    assert [e["event_type"] for e in detail["events"]] == [
        "payment.captured",
        "refund.processed",
        "refund.processed",
    ]
    unknown = {
        "event": "payment.captured",
        "payload": {"payment": {"entity": {"id": "pay_x", "order_id": "order_nope", "amount": 1}}},
    }
    assert _webhook(client, gw, unknown, "evt_4").json()["status"] == "UNKNOWN_ORDER"


def test_razorpay_gateway_calls(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.path.endswith("/orders"):
            return httpx.Response(200, json={"id": "order_RZP123", "status": "created"})
        return httpx.Response(
            200,
            json={
                "id": "pay_RZP1",
                "order_id": "order_RZP123",
                "status": "captured",
                "amount": 50000,
                "method": "upi",
            },
        )

    real = httpx.Client
    monkeypatch.setattr(httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
    gw = RazorpayGateway("rzp_test_key", "secret_k", "whsec")
    assert gw.create_order(50000, "INR", "DON-2026-000001", {"parish": "DNT"}) == "order_RZP123"
    body = json.loads(seen[0].content)
    assert (
        body["amount"] == 50000
        and body["currency"] == "INR"
        and seen[0].headers["authorization"].startswith("Basic ")
    )
    p = gw.fetch_payment("pay_RZP1")
    assert p.status == "captured" and p.amount_paise == 50000 and p.order_id == "order_RZP123"
    import hashlib
    import hmac

    sig = hmac.new(b"secret_k", b"order_RZP123|pay_RZP1", hashlib.sha256).hexdigest()
    assert gw.verify_checkout("order_RZP123", "pay_RZP1", sig) and not gw.verify_checkout(
        "order_RZP123", "pay_RZP2", sig
    )
    assert gw.verify_webhook(b"{}", hmac.new(b"whsec", b"{}", hashlib.sha256).hexdigest())


def test_test_gateway_refused_in_production(
    client: TestClient, tenant: TenantDescriptor, world: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure(client, world)
    monkeypatch.setattr(get_settings(), "env", "production")
    cfg = client.get("/api/v1/public/donations/config", headers=HOST).json()
    assert cfg["available"] is False
    with tenant_session_scope(tenant) as s:
        assert s.get(DonationSettings, 1).gateway == "TEST"  # type: ignore[union-attr]
