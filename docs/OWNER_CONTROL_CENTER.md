# PayOre Owner Control Center

The Owner Control Center is the private business dashboard of the PayOre software owner. It lives at **`/owner`** in the same application but is a completely separate access area:

| | Customer application (`/`) | Owner Control Center (`/owner`) |
|---|---|---|
| Who signs in | Users of one customer company | Owner accounts only (`owner_accounts` table) |
| Created by | Company registration / company admins | `npm run owner:create` on the server |
| Sees | Only its own company's data | Account-level business data of all companies (counts, subscriptions, billing) |
| Never sees | Other companies | Employee names, salaries, payslips or other confidential payroll content |

A customer user — even a company Super Admin — has no role or permission that can open the owner area. Owner endpoints are protected by their own server-side check (`requireOwner`), not by frontend routing.

## 1. Create your owner account

```bash
npm run owner:create
```
It asks for a username, your name and an initial password. Then open **http://localhost:5173/owner/login** (development) or **http://your-server:4000/owner/login** (production) and sign in with the **username**. On the first sign-in you must replace the initial password (12+ characters with upper and lower case letters, a number and a symbol) before any owner page or API works; afterwards you land on the Owner Analytics Dashboard.

There is no owner registration in the web app — owner accounts can only be created on the server with this command.

Forgot the password? On the server: `npm run owner:create -- --reset --username YourUsername --password "Temporary-Pass-123"` (it must be changed again at the next sign-in).

Owner sessions expire after 30 minutes of inactivity; 5 wrong passwords lock the owner account for 30 minutes. Every owner action is written to the append-only `owner_audit_logs` table.

## 2. What you can do

- **Overview** — companies (total/active/inactive/new/paying/free/sponsored/trial/suspended), users by role, employees across companies, revenue (collected, MRR, ARR, pending, overdue, refunds, discounts, complimentary value, revenue by plan), charts, expiring subscriptions, recent activity. Date filters: today, 7/30/90 days, this year, all time, custom.
- **Companies** — searchable directory, company profile (details, administrators, users, employees, plan, payments, history, usage), create a company, suspend / reactivate.
- **Subscriptions** — assign, upgrade, downgrade, extend, cancel; free / trial / active; monthly / annual / custom pricing; discount codes; employee and admin-user limit overrides; optional invoice. The **agreed price is locked** on the company's subscription; later plan price changes only affect new assignments.
- **My Sponsored Companies** — `+ Grant free access`: choose a company, a subscription-equivalent plan, exact features, limits, duration (7 days, 30 days, 3/6 months, 1 year, lifetime, custom date) and a personal note. Sponsored companies show the **OWNER SPONSORED** badge. Extend, upgrade/change, suspend, resume, revoke, convert to paid, view history.
- **Plans & Discounts** — create/edit plans, prices (monthly and annual), limits, trial days, features, enable/disable; promotional discount codes.
- **Payments & Revenue** — payment register (bank transfer, UPI, cash, other, future gateway), invoices, partial payments, refunds, revenue breakdowns, PDF/Excel/CSV financial reports.
- **Product Usage** — DAU/MAU, sign-ins, employees added, payroll runs, payslips, attendance, leave, reimbursements, most-used modules, low-activity companies.
- **Notifications & System** — owner alerts (new company, subscription bought/renewed/cancelled, payment received/failed/overdue, subscription or sponsorship expiring/expired, employee limit reached, account lockouts), owner audit log, registration and billing settings, database backups.

## 3. Money rules (how totals are calculated)

1. **Money collected** = payments with status *success* in the period.
2. **Money pending** = unpaid balance of pending / partially paid invoices (overdue = past due date). Never counted as revenue.
3. **Refunds** = refunds recorded in the period.
4. **Complimentary access value** = monthly value of each sponsorship × days of free access inside the period × 12 / 365. Tracked separately; **never** counted as revenue, and granting free access never creates payments or invoices.
5. **Net collected revenue** = collected − refunds.
- **MRR** = sum of monthly-equivalent agreed prices of *active* and *past-due* paid subscriptions (annual ÷ 12). **ARR** = MRR × 12.
- Failed and pending payments are excluded from collected totals.

PayOre does not move money. Payments are recorded manually after you receive them (bank/UPI/cash). A payment gateway can be added later; the `gateway` method is reserved for it.

## 4. Plans and what customers experience

Default plans (all editable): Free (₹0, 5 employees, 1 admin user), Starter (₹499, 15, 2), Growth (₹999, 50, 10), Business Pro (₹1,999, 150, 25), Enterprise (custom). Annual prices default to 10 × monthly.

- Features outside a company's plan are blocked **on the server** (HTTP 402 with an upgrade message) and hidden in its navigation.
- Employee limits count active employees; user limits count admin-type accounts (Super Admin, HR, Finance, Manager). Employee self-service logins are not limited.
- If a subscription **expires or is cancelled**, the company falls back to Free-plan features and limits — payroll data and history stay intact and readable.
- Only an owner **suspension** blocks a company's users entirely (they are signed out immediately).
- Customers can see their plan, limits and usage in *Settings → PayOre plan*.

## 5. Data isolation

Every customer table carries `company_id`. Root records (employees, departments, payroll runs, …) store it explicitly; employee-linked records (attendance, leave, payslips, reimbursements, …) get it automatically from database triggers. Every customer request runs inside its signed-in user's company context, every query filters by it, and references sent by a client (department, manager, salary structure, leave type, employee) are checked to belong to the same company. Unique codes (employee IDs, leave codes…) are unique per company. Database backups contain every company and are therefore available only to the owner.

Automated tests (`backend/tests/owner.test.ts`) verify that one company cannot read or modify another company's employees, departments, documents, salary structures or payroll runs, that customers cannot reach owner endpoints, and the revenue calculations above.
