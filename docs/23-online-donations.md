# 23 — Online Donations (T18)

Parishioners and external donors give online. Families give from the member portal; anyone else uses the public **Donate** page (`/donate`, linked from the sign-in page). Payments go through **Razorpay**: UPI, cards, net banking and wallets are entered on Razorpay's page and never reach ParishSphere. A gift counts only after the gateway confirms it. It is then posted to the parish ledger once, already approved, and the donor gets a receipt.

## Flow

```mermaid
sequenceDiagram
  participant D as Donor (browser)
  participant P as ParishSphere API
  participant R as Razorpay
  D->>P: POST /public/donations (purpose, amount, donor)
  P->>R: create order (amount in paise, receipt = DON code)
  P-->>D: order id, key id, receipt token
  D->>R: Checkout: pays with UPI / card / net banking
  R-->>D: payment id + signature
  D->>P: POST /public/donations/{id}/verify
  P->>P: verify HMAC(order|payment, key secret)
  P->>R: GET payment → status captured, amount matches
  P->>P: donation PAID → approved ledger entry (source DONATION), receipt email
  R-->>P: webhook payment.captured / payment.failed / refund.processed (HMAC-signed)
```

**Verification** (the spec: "verified through secure payment gateway callbacks/webhooks before marking donations as completed"):
- The browser's report is trusted only if its signature verifies with the parish's key secret **and** the payment, read back from Razorpay, is `captured` for the exact amount. A payment still `authorized` waits as **Processing**.
- If the donor closes the browser, the signed `payment.captured` webhook finishes the job.
- Forged signatures, payments replayed onto another order, and wrong amounts are refused. Forged signatures are audited (`PAYMENT_SIGNATURE_INVALID`, `WEBHOOK_SIGNATURE_INVALID`) even though the request fails.
- **Idempotency:** each webhook event is stored once (`payment_gateway_events`, unique gateway event id). A donation is posted to the ledger once, however many times the browser or the gateway reports it.
- **Refunds** (made in the Razorpay dashboard): `refund.processed` posts an approved correction entry against the original. A partial refund keeps the gift **Paid** and records `refunded_amount`; a full refund makes it **Refunded**.

## Ledger posting

Each paid gift posts one ledger entry:

| Field | Value |
|---|---|
| Kind | Income |
| Category | The purpose's category |
| Account | The configured donation account (a parish account) |
| Organisation | The purpose's organisation, or the giving family's Anbiyam for *Anbiyam contribution* |
| Payment method | UPI / CARD / ONLINE |
| Reference no. | Razorpay payment id |
| Payer | Donor name, the family's name, or "Anonymous donor" |
| Family | Linked for portal gifts |
| Status | **Approved** (`source = DONATION`): the gateway has verified the money, so no manual approval |

Online gifts therefore appear in statements, dashboards, the donation report and the family's portal history like any other income.

## Purposes

Seeded purposes, editable under Finance → Online donations → Settings:

| Purpose | Category | Notes |
|---|---|---|
| General church donation | Donations | |
| Church maintenance | Donations | |
| Festival contribution | Festival collections | |
| Charity | Donations | |
| Building fund | Special contributions | |
| Special projects | Special contributions | |
| Anbiyam contribution | Membership contributions | Portal only; credits the family's Anbiyam |

Each purpose has:
- a name (English and Tamil) and an optional description;
- the income category it is recorded under;
- optionally an organisation it credits (e.g. a *Youth Society contribution*);
- suggested amounts;
- whether it is offered to everyone or only to families in the portal;
- active / inactive.

## Settings

Finance → Online donations → Settings (permission `donation.configure`; Treasurer and Parish Priest):

| Setting | Notes |
|---|---|
| Accept online donations | Off by default |
| Gateway | **Razorpay** (key id, key secret, webhook secret – secrets stored encrypted, write-only) or **Test gateway** |
| Account that receives donations | Required; a parish-level account (usually the bank account linked to Razorpay) |
| Public donation page | Donors without a login (on by default) |
| Anonymous gifts | Allowed by default. The name is hidden in donor lists and on the receipt |
| Minimum / maximum amount | ₹10 – ₹5,00,000 by default |
| Receipt note | E.g. the parish's 80G registration; shown on the donation page |

**The test gateway** runs the same order → checkout → signed result → status → webhook path with real HMAC signatures, but no money moves. The donor sees a clearly labelled *Test payment* dialog. It is meant for demos and for trying the process before the parish has its Razorpay account, and **it is refused in production** (`PS_ENV=production`). The demo seed turns it on.

### Connecting Razorpay

1. Create the parish's own Razorpay account (KYC with the parish's PAN and bank account). The money settles directly into that bank account.
2. In the Razorpay dashboard, go to **Settings → API Keys** and generate a key pair (start with **Test mode** keys).
3. Under **Settings → Webhooks**, add the webhook URL shown on the settings page (`https://<parish>.<domain>/api/v1/public/payments/webhook`) with a secret of your choice. Enable the events `payment.captured`, `payment.failed` and `refund.processed`.
4. In ParishSphere, choose *Razorpay* and enter the key id, key secret and the same webhook secret. Choose the receiving account and turn donations on.
5. Make a small test donation with Razorpay's test cards or UPI. Then switch to **Live mode** keys.

The production nginx Content-Security-Policy already allows Razorpay Checkout (`checkout.razorpay.com`, `api.razorpay.com`).

## Receipts

- After payment, the thank-you page offers **Download receipt** (PDF, the same layout as office receipts).
- If an email was given, the receipt link is emailed.
- The link carries an unguessable token, so donors without an account can open their own receipt and nobody else's.
- Families also find every gift, with receipts, under **Donations** in the portal.

## Data protection

- No card numbers, CVV, UPI PINs or bank credentials are ever received or stored. Only Razorpay's order id, payment id, method name (upi/card/…), amounts and status are kept.
- Webhook payloads are reduced to a summary (ids, amount, status) before storage.
- The public endpoints are rate-limited per IP (30 donation attempts per hour).

## API

| Method | Path | Who |
|---|---|---|
| GET | `/public/donations/config` | Anyone (parish from the host) |
| POST | `/public/donations` | Anyone (if the public page is on) |
| POST | `/public/donations/{id}/verify` · GET `/public/donations/{id}` · GET `…/receipt.pdf` | Holder of the donation's token |
| POST | `/public/donations/{id}/test-pay` | Test gateway only, never in production |
| POST | `/public/payments/webhook` | Razorpay (HMAC-signed) |
| GET / POST | `/portal/donate/config`, `/portal/donate` | Family accounts |
| GET | `/donations`, `/donations/{id}` | `donation.view` (Treasurer, Secretary, Priest) |
| GET / PUT | `/donation-settings` | `donation.configure` |
| GET / POST / PUT | `/donation-purposes` | view: `donation.view`; change: `donation.configure` |

Migration `20261129_0013_online_donations` adds `donation_settings`, `donation_purposes`, `donations` and `payment_gateway_events`.

Still to come: 80G certificates with the donor's PAN (open question Q3) and recurring donations.
