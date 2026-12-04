# PayOre Owner Control Center

PayOre is a **single-company** application: one installation serves exactly one company. The Owner Control Center is your private area at **`/owner`** in the same application, completely separate from the company's own sign-in:

| | Company application (`/`) | Owner Control Center (`/owner`) |
|---|---|---|
| Who signs in | The company's users (admins, HR, finance, managers, employees) | Owner accounts only (`owner_accounts` table) |
| Created by | The company's Super Admin (Settings → Users & roles) | `npm run owner:create` on the server |
| Sees | Everything their roles and permissions allow | Company profile, counts and usage analytics, owner audit log, backups |
| Never sees | The owner area | Salaries, payslips, bank or ID numbers, or other confidential payroll content |

No company user, not even a Super Admin, has any role or permission that opens the owner area. Owner endpoints are protected by their own server-side check (`requireOwner`), not by frontend routing.

## 1. Create your owner account

```bash
npm run owner:create
```
It asks for a username, your name and an initial password. Then open **http://localhost:5173/owner/login** (development) or **http://your-server:4000/owner/login** (production) and sign in with the **username**. On the first sign-in you must replace the initial password (12+ characters with upper and lower case letters, a number and a symbol) before any owner page or API works; afterwards you land on the Owner Analytics Dashboard.

There is no owner registration in the web app — owner accounts can only be created on the server with this command.

Forgot the password? On the server: `npm run owner:create -- --reset --username YourUsername --password "Temporary-Pass-123"` (it must be changed again at the next sign-in).

Owner sessions expire after 30 minutes of inactivity; 5 wrong passwords lock the owner account for 30 minutes. Every owner action is written to the append-only `owner_audit_logs` table.

## 2. Set up the company (once)

On a fresh installation the sign-in page says PayOre has not been set up yet. Sign in to the Owner Control Center: the Overview shows **Set up your company**. Enter the company name and the first administrator's name and email. PayOre creates the company with its default roles, salary structure, leave types, work schedule and letter templates, plus the first **Super Admin** with a temporary password that is shown **once** and must be changed at first sign-in. There is no public registration, and a second company is refused.

The Super Admin then completes the central company profile under **Settings → Company profile** (legal name, address, logo, GSTIN, PAN/TAN, PF/ESI/PT numbers) and the payroll settings under **Settings → Payroll & statutory**.

## 3. What you can see

- **Overview**: active employees, user accounts by role, payroll runs (finalized / in progress, headcount per run), active users today and in the last 30 days, sign-ins, payslips, attendance and leave activity. Date filters: today, 7/30/90 days, this year, all time, custom.
- **Company**: the company profile, Super Administrators and their last sign-in, 30-day usage.
- **Usage Analytics**: daily/monthly active users, sign-ins, employees added, payroll runs, payslips, attendance, leave, reimbursements and the most-used modules (counters only).
- **Notifications & System**: owner alerts (company set up, account lockouts), the append-only owner audit log, database backups, and changing your owner password.

## 4. Data protection

Each company table still carries `company_id`, filled explicitly on root tables and by `BEFORE INSERT` database triggers on employee-linked tables, and every request runs inside the signed-in user's company context. With one company this keeps the data model, the 20 database triggers and the existing safety checks unchanged. Audit logs (`audit_logs`, `owner_audit_logs`) are append-only, enforced by database triggers.

Automated tests (`backend/tests/owner.test.ts`) verify the one-time setup, that a second company is refused, that no plan limits or feature gates remain, that removed billing endpoints are gone, that company users cannot reach owner endpoints, and the private owner login rules.
