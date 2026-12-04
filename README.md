# PayOre — Payroll & HR Management

PayOre is a free, self-hosted payroll and HR web application for companies in **India** (₹ INR, Asia/Kolkata, DD-MM-YYYY, April–March financial year). It runs on your own computer or server with **only free, open-source software** — no paid APIs, no subscriptions, no cloud database.

PayOre supports **many customer companies**, each completely isolated from the others, plus a private **Owner Control Center** (`/owner`) where the software owner manages companies, subscription plans, payments, revenue and personally sponsored free access. See [docs/OWNER_CONTROL_CENTER.md](docs/OWNER_CONTROL_CENTER.md).

**What it does**

| Area | Highlights |
|---|---|
| Dashboard | Live headcount, leave, new joiners, payroll totals, salary trend, departments, birthdays/anniversaries, reminders, recent activity — all from the database |
| Employees | Directory with search/filter/sort/pagination, onboarding checklist, profile with 10 tabs, documents, bank & identity details (encrypted), exit workflow |
| Attendance | Check-in/out, calendar, daily register, bulk entry, CSV import, corrections with approval, work schedules, holidays |
| Leave | Custom leave types & policies, accrual, carry-forward, balances, manager → HR approvals, calendar; unpaid leave reduces pay |
| Payroll | Salary structure builder, effective-dated salaries & revisions (with automatic arrears), bonuses/one-time items, advances, LOP, PF/ESI/PT/TDS, preview → approval → finalize, reversal, bank CSV, payment tracking & reconciliation |
| Payslips | Branded PDF payslips with amount in words, versioning, secure employee access |
| Tax & compliance | Tax regime & investment declarations, TDS estimates (new vs old), PF/ESI/PT/TDS due-date tracker, challan recording, statutory register |
| Contractors | Profiles, invoices, TDS, payments |
| Letters | 7 editable templates (offer, appointment, confirmation, revision, experience, relieving, verification) → PDF |
| Reports | 11 reports with filters; PDF, Excel, CSV export |
| Approvals | One inbox for leave, attendance corrections, reimbursements, payroll, salary revisions and exits, with full history |
| Owner Control Center | Business analytics, companies, subscription plans & discounts, subscriptions, invoices, payments, refunds, revenue reports, product usage, owner-sponsored free access, owner notifications & audit |
| Security | Roles & configurable permissions (enforced on the server), audit log (database-enforced append-only), bcrypt, sessions, CSRF, rate limiting, encrypted identifiers, backups |

> ⚠️ **Statutory disclaimer.** Tax, PF, ESI and Professional Tax calculations use *configurable default rules* (see [docs/PAYROLL_RULES.md](docs/PAYROLL_RULES.md)). They are **estimates**, not legal advice. Review every rate in **Settings → Payroll & statutory** and **Settings → Income tax rules** against current official notifications before using PayOre for real payroll. PayOre never transfers money, files returns or connects to government portals — it produces the numbers, files and records; you make payments through your bank and the official portals.

---

## Contents
1. [Technology](#1-technology) · 2. [System requirements](#2-system-requirements) · 3. [Folder structure](#3-folder-structure)
4. [Install MariaDB](#4-install-mariadb) · 5. [Create the database](#5-create-the-database) · 6. [Install PayOre](#6-install-payore)
7. [Configure](#7-configure-the-environment-file) · 8. [Create tables](#8-create-the-tables) · 9. [Start (development)](#9-start-payore-development)
10. [First admin](#10-create-the-first-super-admin) · 11. [Using PayOre](#11-a-first-payroll-step-by-step) · 12. [Demo data](#12-optional-demo-data)
13. [Tests](#13-automated-tests) · 14. [Production](#14-production-build) · 15. [Backup & restore](#15-backup-and-restore)
16. [Deployment](#16-deployment) · 17. [Troubleshooting](#17-troubleshooting) · 18. [Security notes](#18-security-notes)

---

## 1. Technology

| Layer | Tools (all free / open source) |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, React Router, Lucide icons, Recharts |
| Backend | Node.js, Express 5, TypeScript, Zod validation, express-session, Helmet, express-rate-limit, Multer, PDFKit, ExcelJS, decimal.js, bcryptjs |
| Database | MariaDB Community Server (mysql2 driver), SQL migrations |
| Tests | Vitest + Supertest (runs against a real, disposable MariaDB test database) |

Money is always calculated with **decimal.js** and stored in `DECIMAL` columns — never JavaScript floating point.

## 2. System requirements

- Windows 10/11, macOS or Linux
- **Node.js 20 or newer** (LTS recommended) — <https://nodejs.org>
- **MariaDB Community Server 10.6 or newer** — <https://mariadb.org/download>
- 2 GB RAM, ~1 GB disk; a modern browser (Chrome, Edge, Firefox, Safari)

## 3. Folder structure

```
PayOre/
├── backend/                 Express API (TypeScript)
│   ├── src/
│   │   ├── config/          environment loading
│   │   ├── db/              connection pool, transactions, migration runner
│   │   ├── middleware/      auth & permissions, CSRF, uploads, errors
│   │   ├── modules/         one router per feature (employees, payroll, leave, …)
│   │   ├── services/        business logic (approvals, attendance, leave, pdf, backup…)
│   │   │   └── payroll/     PURE payroll engine, tax, config + DB orchestration
│   │   ├── scripts/         CLI: migrate, create-admin, reset-password, backup, restore, demo
│   │   └── utils/           money, dates, crypto, validation, number-to-words
│   ├── tests/               unit tests (engine) + end-to-end API tests
│   ├── assets/              PayOre logo used in PDFs
│   └── .env.example         configuration template
├── frontend/                React app
│   └── src/ components/ui (component library) · layouts · pages · hooks · lib · context · styles
├── database/migrations/     SQL schema + reference data (applied in order)
├── storage/                 documents, receipts, generated PDFs, branding, backups (git-ignored)
├── scripts/setup.mjs        interactive .env generator
└── docs/                    architecture & payroll rules
```

Business logic lives in backend services; the payroll calculation (`backend/src/services/payroll/engine.ts`) is a pure, fully unit-tested module with no database access.

## 4. Install MariaDB

**Windows**
1. Download the MSI from <https://mariadb.org/download> (or run `winget install MariaDB.Server` in a terminal).
2. Run the installer. Set a **root password** you will remember, keep port **3306**, tick **"Install as service"** and **UTF8**.
3. The service starts automatically. The tools are in `C:\Program Files\MariaDB <version>\bin`.

**macOS** — `brew install mariadb` then `brew services start mariadb`.
**Ubuntu/Debian** — `sudo apt install mariadb-server` then `sudo mysql_secure_installation`.

## 5. Create the database

Open a terminal and start the MariaDB client as root (Windows: use the "MariaDB Client" shortcut, or `"C:\Program Files\MariaDB 11.4\bin\mariadb.exe" -u root -p`):

```sql
CREATE DATABASE payore CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE payore_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;  -- only for automated tests
CREATE USER 'payore'@'localhost' IDENTIFIED BY 'choose-a-strong-password';
CREATE USER 'payore'@'127.0.0.1' IDENTIFIED BY 'choose-a-strong-password';
GRANT ALL PRIVILEGES ON payore.*      TO 'payore'@'localhost', 'payore'@'127.0.0.1';
GRANT ALL PRIVILEGES ON payore_test.* TO 'payore'@'localhost', 'payore'@'127.0.0.1';
FLUSH PRIVILEGES;
```

PayOre uses this dedicated `payore` user, never `root`.

## 6. Install PayOre

```bash
cd PayOre
npm install
```
This installs the backend and frontend together (npm workspaces). Only free, open-source packages are used.

## 7. Configure the environment file

```bash
npm run setup
```
The helper asks for your MariaDB details and writes `backend/.env`, generating a random `SESSION_SECRET` and a 256-bit `DATA_ENCRYPTION_KEY`.
Prefer doing it by hand? Copy `backend/.env.example` to `backend/.env` and fill it in (see comments in the file).

> 🔑 **Back up `DATA_ENCRYPTION_KEY`.** PAN, Aadhaar and bank account numbers are encrypted with it. If it is lost or changed, that data cannot be decrypted. Never commit `.env` to Git (it is already in `.gitignore`).

## 8. Create the tables

```bash
npm run db:init
```
Runs every file in `database/migrations` in order and records what was applied (safe to run again; later upgrades only apply new files — use `npm run db:migrate`).

## 9. Start PayOre (development)

```bash
npm run dev
```
- API: <http://localhost:4000> (auto-restarts on code changes)
- App: **<http://localhost:5173>** (open this in your browser)

## 10. Create your owner account and the first company

**Owner (you, the software owner):**
```bash
npm run owner:create
```
Then sign in at <http://localhost:5173/owner/login>. Details: [docs/OWNER_CONTROL_CENTER.md](docs/OWNER_CONTROL_CENTER.md).

**A customer company:** open <http://localhost:5173/register> ("Register your company" on the sign-in page). The person who registers becomes that company's Super Admin. You can also create companies from *Owner Control Center → Companies → Create company*, and you can turn self-registration off in *Owner → Notifications & System → Platform settings*.
**Forgot a password?** A Super Admin can reset any user in *Settings → Users*. If you are locked out entirely, run on the server:
```bash
npm run admin:reset-password -- you@company.com
```
It prints a one-time temporary password that must be changed at the next sign-in.

## 11. A first payroll, step by step

1. **Settings → Company profile** — address, PAN/TAN, logo (used on payslips & letters).
2. **Settings → Departments & designations**, **Work schedules**, **Leave policies**, and **Attendance → Holidays**.
3. **Settings → Payroll & statutory** and **Income tax rules** — review every value for your state and the current year.
4. **Employees → Add employee** (tick *Create a PayOre login* to give them self-service). Add bank details on the profile.
5. **Payroll → Salary structures** — adjust the standard structure or build your own (live preview).
6. **Payroll → Employee salaries → Assign / revise** — set each employee's annual CTC.
7. Through the month: attendance, leave, reimbursements, bonuses (*Payroll → Bonuses & one-time*).
8. **Payroll → Run payroll** → pick the month → review the employee-wise preview (click a row for the full calculation).
9. **Submit for approval** → an approver (*Approvals* or the run page) approves → **Finalize & generate payslips**.
10. **Bank transfer CSV** → pay through your bank → **Record payment** with the UTR (or **Reconcile** with the bank's CSV).
11. **Tax & Compliance → Compliance tracker** — record PF/ESI/PT/TDS challans after paying them on the official portals.

**Corrections.** Before finalizing, just fix data and *Recalculate*. After finalizing, records are locked: either add an adjustment to next month, or **Reverse** the run (reason required, fully audited) and run it again. Back-dated salary revisions automatically create arrears in the next payroll.

**Roles.** Super Admin (everything), HR Admin (people, attendance, leave, documents, letters), Finance Admin (payroll, salaries, reimbursements, tax, contractors, financial reports), Manager (approves direct reports), Employee (own data and requests). Change what each role can do in *Settings → Users & roles → Role permissions*. All checks are enforced by the server.

## 12. Optional: demo data

> The demo seeder creates two fictional companies (a full-featured "Demo Company" and a small "Sample Startup") so you can see company isolation, plus no payments (revenue stays ₹0 — PayOre never shows fabricated revenue). Create a demo owner with `DB_NAME=payore_demo npx tsx src/scripts/create-owner.ts` to explore the Owner Control Center.


To explore PayOre with fictional sample data **without touching your real database**:

1. Create a separate database and grant access (as MariaDB root):
   ```sql
   CREATE DATABASE payore_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   GRANT ALL PRIVILEGES ON payore_demo.* TO 'payore'@'localhost', 'payore'@'127.0.0.1';
   ```
2. Add `DEMO_PASSWORD=SomeDemoPass123` to `backend/.env` (the password for all demo logins).
3. Fill it and start it (port 4100):
   ```bash
   cd backend
   set DB_NAME=payore_demo&& npx tsx src/scripts/migrate.ts && npx tsx src/scripts/seed-demo.ts     # Windows cmd
   DB_NAME=payore_demo npx tsx src/scripts/migrate.ts && DB_NAME=payore_demo npx tsx src/scripts/seed-demo.ts   # macOS/Linux
   cd .. && npm run demo
   ```
4. Open <http://localhost:4100> and sign in as `admin@demo.payore.local` (Demo Company Super Admin; or `sara.khan@…` HR, `ishaan.reddy@…` Finance, `aarav.mehta@…` Manager, `kabir.nair@…` Employee — all `@demo.payore.local`).

Demo employees use codes `DEMO001`–`DEMO010` and are flagged `is_demo = 1`. The seeder refuses to run on a database that contains real employees. **Demo payroll figures are not real financial records.**

## 13. Automated tests

```bash
npm test
```
- `backend/tests/engine.test.ts` — payroll engine: full month, LOP, half days, mid-month joiner and exit, salary revision split, ESI, February PT, bonuses/arrears/reimbursements/advances, TDS (new & old regime, rebate, marginal relief, mid-year adoption), amount in words.
- `backend/tests/owner.test.ts` — multi-company isolation (cross-company reads/writes blocked), plan limits and feature gating, owner authorization, sponsored free access lifecycle, subscriptions with locked prices, invoices, partial payments, refunds, revenue/MRR maths, suspension, append-only owner audit.
- `backend/tests/api.test.ts` — end-to-end against MariaDB (`DB_NAME_TEST`, **dropped and recreated every run**): setup, login/CSRF, RBAC, employee create/update/validation/encryption, audit trail, leave approval, payroll with LOP & joiner, duplicate prevention, approval, finalization, payslip PDF & access control, attendance lock, bank file & payments, arrears from back-dated revision, reversal & re-run, reimbursement workflow & upload validation, report exports, append-only audit log, dashboard.

## 14. Production build

```bash
npm run build      # compiles backend to backend/dist and frontend to frontend/dist
npm start          # one Node process serves the API and the built app on PORT (default 4000)
```
In production set in `backend/.env`: `NODE_ENV=production`, and `COOKIE_SECURE=true` **when served over HTTPS**. Keep it running with a process manager, e.g. `npm install -g pm2` then `pm2 start "npm start" --name payore` and `pm2 save`.

## 15. Backup and restore

Backups contain **every company's data**, so in the app they are available only in the **Owner Control Center → Notifications & System → Backups**.

**What to back up:** (1) the database, (2) the `storage/` folder (documents, receipts, PDFs, logo), (3) `backend/.env` (especially `DATA_ENCRYPTION_KEY`). Store copies off the machine (external drive / encrypted cloud folder).

**Create a backup**
- In the app: *Owner Control Center → Notifications & System → Backups → Create backup now* (then *Download*), or
- `npm run db:backup` → writes `storage/backups/payore-<db>-<timestamp>.sql`.

Both use `mariadb-dump`; if it is not on your PATH set `MARIADB_BIN_DIR` in `backend/.env` (e.g. `C:\Program Files\MariaDB 11.4\bin`). Schedule a daily backup with Windows Task Scheduler or cron: `cd /path/to/PayOre && npm run db:backup`.

**Restore** (replaces current data — stop PayOre first):
```bash
npm run db:restore -- storage/backups/payore-payore-2026-12-01-10-00-00.sql
```
Type `RESTORE` to confirm, copy back the `storage/` folder, keep the same `DATA_ENCRYPTION_KEY`, then start PayOre. Test a restore into a spare database occasionally.

## 16. Deployment

PayOre is a single Node.js process plus MariaDB, so it runs on any machine you control:

- **Office PC / mini-server on your LAN (free):** install as above, run `npm run build && npm start`, and let colleagues open `http://<server-ip>:4000`. Allow the port in the firewall. Fine for a small office network.
- **Your own VPS / cloud VM:** install Node.js + MariaDB, clone the folder, configure `.env`, build, run with pm2, and put **Caddy** or **Nginx** in front for HTTPS (Caddy gets free Let's Encrypt certificates automatically: `payroll.example.com { reverse_proxy localhost:4000 }`). Then set `COOKIE_SECURE=true`.
- **Free-tier hosting caveats:** most free app hosts do **not** include MariaDB, have **ephemeral disks** (uploaded documents and PDFs disappear on restart), sleep when idle, and may not allow scheduled backups. If you use one, you must point `DB_*` at a MariaDB server you run elsewhere and mount persistent storage for `storage/`. For real payroll data, a machine you control is strongly recommended. A domain name is optional — you can always use the IP address.
- Never expose MariaDB port 3306 to the internet; only PayOre should connect to it.

### 16a. Free hosting: Vercel + a free hosted MySQL database

PayOre includes a ready Vercel setup (`vercel.json` + `api/index.mjs`): the React app is served as static files and the whole API runs as one serverless function.

1. **Database** — create a free MySQL service (for example Aiven's free MySQL plan). It must support triggers. Note its host, port, user, password, database name and download its CA certificate. Keep "allowed IP addresses" as narrow as the provider allows; the connection is always encrypted (TLS).
2. **Create the tables** from your computer, pointing the migration runner at the hosted database (values set only in your shell, never in a file you commit):
   `DB_HOST=… DB_PORT=… DB_USER=… DB_PASSWORD=… DB_NAME=… DB_SSL=true npm run db:migrate`
3. **Create the owner account** the same way: `OWNER_INITIAL_PASSWORD=… npm run owner:create -- --username <name> --name "<Your name>"` (you must change it at first login).
4. **Vercel project** — import the GitHub repository (Framework preset: *Other*; build settings come from `vercel.json`) and add these environment variables in *Settings → Environment Variables*:
   `NODE_ENV=production`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL=true` (or `DB_SSL_CA`), `DB_POOL_SIZE=3`, `SESSION_SECRET` (long random), `DATA_ENCRYPTION_KEY` (64 hex chars — keep a safe copy; losing it makes PAN/Aadhaar/bank numbers unreadable), `COOKIE_SECURE=true`, `STORAGE_DRIVER=database`.
5. Deploy, then open the `*.vercel.app` URL.

On Vercel, uploads and generated PDFs are stored in the database (`stored_files` table), so nothing is lost between requests. In-app backups are disabled there — use your database provider's backup feature instead. Free tiers have limits (database size, function time); for large companies a machine you control remains the recommended option.

## 17. Troubleshooting

| Problem | Fix |
|---|---|
| `Cannot connect to MariaDB` | Is the MariaDB service running? (Windows: *Services* → MariaDB). Check `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` in `backend/.env`. |
| `ER_ACCESS_DENIED_ERROR` | Wrong user/password, or the GRANT in step 5 was not run for both `localhost` and `127.0.0.1`. |
| `The database has no PayOre tables yet` | Run `npm run db:init`. |
| `DATA_ENCRYPTION_KEY must be exactly 64 hexadecimal characters` | Run `npm run setup` or generate one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| Port 4000 or 5173 already in use | Change `PORT` in `backend/.env` (and the proxy target in `frontend/vite.config.ts`), or stop the other program. |
| "Security token missing or expired" | Refresh the page (session expired). |
| Account locked | Wait the lock period, or a Super Admin clicks *Unlock* in Settings → Users. |
| "…not included in your plan" (402) | The company's plan lacks that feature. The owner changes the plan or grants sponsored access in the Owner Control Center. |
| "Your company account is suspended" | The owner suspended the company. Reactivate it in Owner Control Center → Companies. |
| Backup fails: `mariadb-dump was not found` | Set `MARIADB_BIN_DIR` in `backend/.env`. |
| Payroll shows "No salary assigned" for someone | Assign a salary in *Payroll → Employee salaries*. |
| TDS seems high in the first PayOre month | If PayOre was adopted mid-year, earlier months are estimated at the current salary. Employees can enter the actual salary/TDS before PayOre in their tax declaration. |

## 18. Security notes

- Passwords: bcrypt (cost 12); account lock after repeated failures; login rate limiting.
- Sessions: server-side (stored in MariaDB), HTTP-only `SameSite=Strict` cookies, inactivity timeout, session ID regenerated on login.
- CSRF: synchronizer token required on every state-changing request.
- Authorization: role permissions checked on every API route; employees can only reach their own records; managers only their direct reports.
- Data: PAN, Aadhaar and bank account numbers encrypted with AES-256-GCM and masked in the UI; revealing them requires a permission and is audited.
- Uploads: 5 MB limit, file type verified from content (PDF/PNG/JPG/WEBP), random file names, served only through permission-checked endpoints.
- SQL injection: parameterized queries only. XSS: React escaping + Helmet Content-Security-Policy.
- Audit: important actions logged with user, IP and before/after values; the `audit_logs` table rejects UPDATE/DELETE via database triggers.

---
More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/PAYROLL_RULES.md](docs/PAYROLL_RULES.md) · [docs/OWNER_CONTROL_CENTER.md](docs/OWNER_CONTROL_CENTER.md)
