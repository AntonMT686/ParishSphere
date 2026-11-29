# 24 — Super Admin Console & Support Access

One ParishSphere installation serves many parishes. Each parish has:
- its own database;
- its own address (`<subdomain>.<domain>`);
- its own users, starting with its parish administrator.

The **super admin** (platform administrator) runs the installation from the **console**:
- at the bare domain, `https://<domain>/platform`;
- in development, `http://parishsphere.localhost/platform`.

The console has its own sign-in. Platform accounts are not parish users, and a parish login never opens the console.

## Signing in

Create the first super admin on the server:

```bash
docker compose -f infra/docker-compose.dev.yml exec api ps-admin create-superadmin --email admin@parishsphere.org --name "Platform Admin" --password "ChangeMe-Now1"
```

`make seed-demo` already creates this account. In production, use `docker compose -f infra/docker-compose.prod.yml exec api ps-admin create-superadmin …` without `--password`, and the command prompts for one.

Then open `/platform` and sign in with the email and password. The console keeps you signed in while you use it, up to **12 hours** after you entered the password. Closing the browser tab signs you out.

## What the console does

| Page | What you can do |
|---|---|
| **Overview** | Number of parishes (active, on trial, suspended, archived), dioceses, live support sessions; recent support sessions |
| **Parishes** | Search and filter by diocese and status. **New parish** registers the parish, creates its database and its first administrator in one step |
| **Parish** | Details, database version, and figures from the parish database (families, members, staff users, family logins, last staff sign-in). **Change status**: Activate, Trial, Suspend, Archive (with remarks). **Retry provisioning** if setting up the database failed. **Parish site** opens the parish's sign-in page |
| | **Parish administrators**: add another administrator; help a locked-out administrator with an **emailed reset link** or a **temporary password**. A reset unlocks the account, and a temporary password also signs the administrator out everywhere and must be changed at the next sign-in |
| | **Open as administrator**: support access (below) |
| | **Platform activity**: everything platform admins did for this parish |
| **Dioceses** | List and create dioceses; every parish belongs to one |
| **Support sessions** | Every support session in every parish: who, why, when, and its state. **End now** for live ones |

### New parish

1. Choose the diocese and enter the name, a code (letters and digits, e.g. `STPAUL`), the subdomain (defaults to the code in lower case: `stpaul.<domain>`), city and language.
2. Enter the first administrator's username, name and, preferably, email:
   - **With an email**, the administrator receives a "set your password" link, valid for 72 hours.
   - **Without an email**, the console shows a **temporary password once**. Hand it over; the administrator must choose their own password at the first sign-in.
3. **Create parish** takes a few seconds while the parish database is created and seeded (roles, workflows, finance categories, donation purposes).

The administrator then signs in at `https://stpaul.<domain>` and sets up the parish (profile, priests, organisations, users). This is the same as `ps-admin provision-parish` in [21 — Installation](21-installation.md#25-first-parish).

**Suspending** a parish stops every sign-in and every API call for it immediately. No data is deleted, and **Activate** brings it back. **Archive** works the same way for parishes that have closed.

## Support access ("Open as administrator")

When a parish asks for help, the super admin can work inside the parish as an administrator for a limited time. Every step is recorded.

1. On the parish page, choose **Open as administrator**.
2. Enter the **reason** (for example, "Office asked for help with the Christmas notices") and a **duration**: 15, 30, 60 or 120 minutes.
3. Click **Open \<parish\>**. A new tab opens the parish site, already signed in. A banner on every screen reads *"Platform support session: \<your name\> (platform support) … Ends \<time\>"* and has an **End session** button.

### Safeguards

| Safeguard | How |
|---|---|
| One-time link | The link carries a random code that works **once**, for **two minutes**, only on **that parish**. It is in the part of the address after `#`, so it never reaches server logs, and the page removes it from the address bar. Only its hash is stored. |
| Time limit | The parish session ends at the chosen time at the latest. It cannot be extended: start a new session instead. Idle sessions still time out after 30 minutes. |
| Ending early | **End now** in the console signs the session out immediately. **End session** in the banner does the same from inside the parish. |
| Who did what | The session belongs to a support account named after the super admin, for example *"Platform Admin (platform support)"* with username `support.admin.4q9k`. Every change appears in the **parish's own audit log** under that name. The start (`SUPPORT_SESSION_START`, with the reason) and the end are logged there too. The console's **Platform activity** and **Support sessions** pages log the same from the platform side. |
| Rights | Parish Administrator rights: users, roles, settings, and everything a Parish Administrator can see. |
| Not a real member of staff | The support account cannot sign in with a password. It is not listed among the parish's users, is never asked to review or approve anything, and never counts as the parish's "last administrator". Outside a support session it is inactive. |
| Who can | Super admins only. Diocese-level platform users can see their parishes but cannot open them. Suspended or archived parishes cannot be opened. |

## Running it

**Docker (Windows/macOS/Linux)**, after `git pull`:

```bash
docker compose -f infra/docker-compose.dev.yml up -d --build
```

The `migrate` step adds the `support_grants` table (master migration 0002). If you rebuilt from scratch, create the super admin and demo parish:

```bash
docker compose -f infra/docker-compose.dev.yml exec api ps-admin create-superadmin --email admin@parishsphere.org --name "Platform Admin" --password "ChangeMe-Now1"
docker compose -f infra/docker-compose.dev.yml exec api ps-admin seed-demo
```

Open **http://parishsphere.localhost/platform** and sign in with `admin@parishsphere.org` / `ChangeMe-Now1`. To get a second demo parish, either create one from **New parish**, or fill one with demo data:

```bash
docker compose -f infra/docker-compose.dev.yml exec api ps-admin seed-demo --parish STPAUL --name "St. Paul's Church"
```

It then opens at **http://stpaul.parishsphere.localhost**.

**Without Docker** (Vite on `http://localhost:5173`), open `http://localhost:5173/platform`. Support links then stay on `localhost:5173` and carry the parish code, because plain `localhost` has no parish subdomains. **Parish site** opens the sign-in page with the parish code filled in.

## API

All console calls go to `/api/v1/platform` with the console's bearer token.

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login`, `/auth/renew` · GET `/auth/me` | Renewal keeps the original sign-in time (12-hour limit) |
| GET | `/overview` | Counts |
| GET / POST | `/dioceses` · GET / PATCH `/dioceses/{id}` | |
| GET / POST | `/parishes` · GET `/parishes/{id}` | POST provisions the parish; without `admin_email` the response carries `admin_temporary_password` once |
| POST | `/parishes/{id}/provision` · PATCH `/parishes/{id}/status` | |
| GET | `/parishes/{id}/stats` | Read from the parish database |
| GET / POST | `/parishes/{id}/admins` · POST `/parishes/{id}/admins/{admin}/reset-password` | `method`: `EMAIL` or `TEMPORARY`; only parish administrators can be reset |
| POST | `/parishes/{id}/support` | `{reason, minutes 15–120}` → one-time `code` |
| GET | `/support?parish=` · POST `/support/{grant}/end` | |
| GET | `/parishes/{id}/audit` | Platform activity for the parish |

On the parish side, `POST /api/v1/auth/support/exchange {code}` turns the code into a normal parish session. It is rate-limited per IP. `GET /auth/me` then reports `account_type: "SUPPORT"` and `support_ends_at`.
