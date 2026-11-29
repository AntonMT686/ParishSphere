"""Payment gateways behind one small interface.

* :class:`RazorpayGateway` – Razorpay Orders + Checkout. The browser pays on Razorpay's page; we receive
  ``order_id``, ``payment_id`` and an HMAC signature, verify the signature with the key secret, then ask
  Razorpay for the payment's status. Webhooks (signed with the webhook secret) confirm captures,
  failures and refunds even when the donor closes the browser.
* :class:`TestGateway` – for development, demos and automated tests: no money moves, but the same
  order → checkout → signature → status → webhook path runs (with HMAC signatures). Refused in production.

Nothing card- or bank-related ever reaches this server; only gateway ids, amounts and the method name.
"""

from __future__ import annotations

import hashlib
import hmac
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import generate_token

RAZORPAY_API = "https://api.razorpay.com/v1"


class GatewayError(AppError):
    status_code = 502
    code = "PAYMENT_GATEWAY_ERROR"
    message = "The payment gateway could not be reached. Please try again."


@dataclass
class PaymentInfo:
    id: str
    order_id: str | None
    status: str  # created | authorized | captured | failed | refunded
    amount_paise: int
    method: str | None = None
    error: str | None = None


def _hmac(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


class Gateway(Protocol):
    name: str
    key_id: str

    def create_order(self, amount_paise: int, currency: str, receipt: str, notes: dict[str, str]) -> str: ...
    def verify_checkout(self, order_id: str, payment_id: str, signature: str) -> bool: ...
    def fetch_payment(self, payment_id: str) -> PaymentInfo: ...
    def verify_webhook(self, body: bytes, signature: str) -> bool: ...


class RazorpayGateway:
    name = "RAZORPAY"

    def __init__(self, key_id: str, key_secret: str, webhook_secret: str | None) -> None:
        self.key_id, self._secret, self._webhook_secret = key_id, key_secret, webhook_secret

    def _client(self) -> httpx.Client:
        return httpx.Client(base_url=RAZORPAY_API, auth=(self.key_id, self._secret), timeout=15)

    def create_order(self, amount_paise: int, currency: str, receipt: str, notes: dict[str, str]) -> str:
        try:
            with self._client() as c:
                r = c.post(
                    "/orders",
                    json={"amount": amount_paise, "currency": currency, "receipt": receipt, "notes": notes},
                )
        except httpx.HTTPError as exc:
            raise GatewayError() from exc
        if r.status_code >= 400:
            raise GatewayError(details=[{"field": "gateway", "message": _error(r)}])
        return str(r.json()["id"])

    def verify_checkout(self, order_id: str, payment_id: str, signature: str) -> bool:
        return hmac.compare_digest(_hmac(self._secret, f"{order_id}|{payment_id}".encode()), signature or "")

    def fetch_payment(self, payment_id: str) -> PaymentInfo:
        try:
            with self._client() as c:
                r = c.get(f"/payments/{payment_id}")
        except httpx.HTTPError as exc:
            raise GatewayError() from exc
        if r.status_code >= 400:
            raise GatewayError(details=[{"field": "gateway", "message": _error(r)}])
        return payment_from(r.json())

    def verify_webhook(self, body: bytes, signature: str) -> bool:
        if not self._webhook_secret:
            return False
        return hmac.compare_digest(_hmac(self._webhook_secret, body), signature or "")


def payment_from(p: dict[str, Any]) -> PaymentInfo:
    return PaymentInfo(
        id=str(p.get("id")),
        order_id=p.get("order_id"),
        status=str(p.get("status")),
        amount_paise=int(p.get("amount") or 0),
        method=p.get("method"),
        error=p.get("error_description"),
    )


def _error(r: httpx.Response) -> str:
    try:
        return str(r.json()["error"]["description"])[:200]
    except Exception:
        return f"HTTP {r.status_code}"


class TestGateway:
    """In-process stand-in for Razorpay (development, demos, CI). Signatures are real HMACs."""

    name = "TEST"
    key_id = "test_key"

    def __init__(self, tenant_code: str) -> None:
        base = get_settings().secret_key.get_secret_value()
        self._secret = _hmac(base, f"test-gateway:{tenant_code}".encode())
        self.webhook_secret = _hmac(base, f"test-webhook:{tenant_code}".encode())

    def create_order(self, amount_paise: int, currency: str, receipt: str, notes: dict[str, str]) -> str:
        return f"order_test_{generate_token(9).replace('-', '').replace('_', '')[:14]}"

    def verify_checkout(self, order_id: str, payment_id: str, signature: str) -> bool:
        return hmac.compare_digest(_hmac(self._secret, f"{order_id}|{payment_id}".encode()), signature or "")

    def fetch_payment(self, payment_id: str) -> PaymentInfo:
        # Stateless: test payment ids carry their outcome and amount (pay_test_<random>_<ok|fail>_<paise>).
        try:
            _, _, _rand, outcome, paise = payment_id.split("_")
            ok, amount = outcome == "ok", int(paise)
        except ValueError as exc:
            raise GatewayError(details=[{"field": "payment_id", "message": "Unknown test payment"}]) from exc
        return PaymentInfo(
            id=payment_id,
            order_id=None,
            status="captured" if ok else "failed",
            amount_paise=amount,
            method="upi" if ok else None,
            error=None if ok else "Payment declined by the test bank",
        )

    def verify_webhook(self, body: bytes, signature: str) -> bool:
        return hmac.compare_digest(_hmac(self.webhook_secret, body), signature or "")

    # ---------------------------------------------------------------- the simulated checkout page
    def pay(self, order_id: str, amount_paise: int, succeed: bool) -> dict[str, str]:
        """What Razorpay Checkout hands the browser after the donor pays (or fails)."""
        rand = generate_token(9).replace("-", "").replace("_", "")[:14]
        pid = f"pay_test_{rand}_{'ok' if succeed else 'fail'}_{amount_paise}"
        sig = _hmac(self._secret, f"{order_id}|{pid}".encode())
        return {"razorpay_order_id": order_id, "razorpay_payment_id": pid, "razorpay_signature": sig}

    def sign_webhook(self, body: bytes) -> str:
        return _hmac(self.webhook_secret, body)
