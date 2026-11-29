# 22 — Member Portal (T17)

A separate, simpler interface where families sign in with their **Family ID** to see their records, parish notices, events and donations, and to ask the parish office to correct their details. Nothing a family does changes the official records directly: every correction is approved first.

## Family accounts

- A family account is an ordinary `users` row with `account_type = FAMILY` and `family_id` set. Its username is the family code (`FAM000123`). It therefore has everything a staff login has:
  - Argon2 password hashing;
  - lockout after 5 failures;
  - 30-minute idle timeout and 12-hour maximum session;
  - password reset by email (when the family has an email address);
  - sessions and audit.
- All members of a family share the one login, as the brief asks. Individual member logins can be added later as `account_type = MEMBER` using `users.member_id`, without changing the design.
- **Portal-only:** the API refuses a family account on every endpoint outside:
  - `/portal/*`;
  - sign-in (`/auth/*`);
  - notifications;
  - file downloads.

  It gets `403 PORTAL_ONLY`. `/auth/me` returns `account_type` and no staff permissions. The frontend sends family accounts to `/portal`, and staff accounts away from it.
- **Giving access** (family page → *Member portal* card, permission `family.manage_portal`):
  - *Give portal access* creates the login with a one-time password, shown once on a printable slip. The family chooses its own password at first sign-in.
  - *Reset password* issues a new one-time password and signs the family out everywhere.
  - *Turn off portal access* deactivates the login.

  Every action is audited (`PORTAL_ENABLED`, `PORTAL_PASSWORD_RESET`, `PORTAL_DISABLED`). The new permission goes to the Parish Secretary, Administrator and Priest roles automatically, including in existing parishes.
- Family accounts do not appear in Administration → Users or in staff search.

## What families see

| Page | Content |
|---|---|
| **Home** | Welcome message, latest notices, upcoming events (parish events plus those of the family's organisations), waiting requests, parish contact details and clergy |
| **My family** | Address and contact details; Anbiyam with meeting time and leaders; members (head first); the family's societies and organisations |
| **Notices** | Live notices for the family. *Everyone* notices plus notices targeted at the family's Anbiyam or at any organisation the family or one of its members belongs to. English / தமிழ் switch; attachments |
| **Donations** | Approved donations recorded against the family, totals for the financial year and overall, a PDF receipt for each. Online giving arrives with T18 |
| **Requests** | The family's correction requests, their status and the parish office's reply |

**Configurable visibility.** Parish settings → *Member portal* (`settings.update`):

| Setting | Default |
|---|---|
| Portal on/off | on |
| Members' dates of birth | on |
| Members' phone numbers and email | on |
| Sacrament dates and places | **off** (confidential) |
| Donation history | on |
| Correction requests | on |
| Welcome message (English, Tamil) | — |

Administrative, financial and other families' data are never exposed. Families also receive notifications, and email for important ones, for notices meant for them and for decisions on their requests.

## Correction requests

| Kind | Fields a family may change |
|---|---|
| `UPDATE_FAMILY` | phone, email, address lines, city, state, PIN code |
| `UPDATE_MEMBER` | first/last name, Tamil name, phone, email, education, occupation, marital status, date of birth (if shown) |
| `ADD_MEMBER` | first/last name, gender, relationship to head, date of birth |
| `OTHER` | free text (e.g. "our grandfather passed away"); the office acts on it in the registers |

How a request is handled:
- Only changed fields are sent. The values at submission time are kept next to the requested ones.
- Requests that change nothing are refused. So are fields outside these lists and members of other families.
- Each request (`portal_requests`, code `REQ-2026-0001`) starts an approval through the workflow engine. Entity type `PORTAL_REQUEST`, seeded definition `PORTAL_REQUEST_DEFAULT`:
  - reviewer: Parish Secretary;
  - SLA: 5 days, escalating to the Parish Priest;
  - editable in the workflow designer.
- The reviewer sees the request under **People → Portal requests** and in *My Approvals*. The page compares the current record with the requested value.
- **Approve** writes the change to the official record inside the approval transaction. It is re-validated against today's data. A `CORRECTED` (or `MEMBER_ADDED`) entry goes into the family history, and an `APPLIED` audit row records the old and new values.
- **Reject** and **Return** send the reviewer's comment to the family. A returned request is sent again as a new one.
- The family can withdraw a request until it is decided.

## API

| Method | Path | Who |
|---|---|---|
| GET | `/portal/home`, `/portal/family`, `/portal/notices`, `/portal/notices/{id}` | Family account |
| GET | `/portal/donations`, `/portal/donations/{id}/receipt.pdf` | Family account (if donations are shown) |
| GET / POST | `/portal/requests`; POST `/portal/requests/{id}/withdraw` | Family account (if requests are allowed) |
| GET / POST | `/families/{id}/portal-account`; POST `…/portal-account/disable` | `family.view` / `family.manage_portal` (Anbiyam-scoped) |
| GET | `/portal-requests`, `/portal-requests/{id}` | `family.view` (scoped) |
| GET / PUT | `/portal-settings` | `settings.view` / `settings.update` |

Migration `20261129_0012_member_portal`:
- `users.account_type` (default `STAFF`);
- `users.family_id` (unique);
- `parish_profile.portal_settings`;
- the `portal_requests` table.

## Demo

`ps-admin seed-demo` gives the Fernando family a login: **`FAM000002`** with the demo password. One phone-number correction is already waiting with the Parish Secretary (`mary`). The end-to-end suite covers the full portal path:
1. The family signs in and can't reach the administration screens.
2. It asks for a correction.
3. The Secretary approves it.
4. The family sees the approved request and the updated record.
