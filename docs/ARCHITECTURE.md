# PayOre architecture

## Overview
```
Browser (React + Vite build)
   │  HTTPS, session cookie + X-CSRF-Token
   ▼
Express API (Node.js, TypeScript)  ── serves frontend/dist in production
   ├─ middleware: helmet, rate limit, session (MariaDB store), CSRF, requireAuth, requirePerm
   ├─ modules/*        HTTP routes + validation (Zod) per feature
   ├─ services/*       business logic: approvals engine, attendance/LOP, leave balances, payroll orchestration,
   │                   PDF rendering, payslips, backups, settings, notifications, audit
   └─ services/payroll/engine.ts + tax.ts   pure calculation functions (decimal.js)
   ▼
MariaDB (InnoDB, utf8mb4) ── migrations in database/migrations
Local disk: storage/ (documents, receipts, generated PDFs, branding, backups)
```

## Key design decisions
- **Multi-company with strict isolation.** Every customer table carries `company_id` (explicit on root tables, filled by `BEFORE INSERT` triggers from the employee on child tables). `requireAuth` runs each request inside an AsyncLocalStorage company context (`src/tenancy.ts`, `cid()`), and every query filters by it. Role definitions are global but role *permissions* are per company. `users.company_id` is the company membership (a separate `company_members` table was not needed).
- **Owner Control Center** (`src/owner/*`): separate `owner_accounts`, separate login and `requireOwner` middleware, append-only `owner_audit_logs`. Platform tables: `subscription_plans`, `plan_features`, `company_subscriptions`, `subscription_history`, `subscription_invoices`, `payment_transactions`, `payment_refunds`, `sponsored_companies`, `sponsored_access_history`, `promotional_discounts`, `owner_notifications`, `company_usage_analytics` (+ `company_module_usage`, `user_daily_activity`), `platform_settings`.
- **Entitlements** (`services/entitlements.ts`): plan features/limits, owner sponsorship overrides, expiry fallback to Free; enforced with `requireFeature()` and capacity checks on the server.
- **Pure payroll engine.** All salary, LOP, statutory and tax maths is in pure functions that receive plain inputs (assignments, LOP dates, one-time items, YTD totals) and return a full breakdown. `payrollService.ts` gathers inputs from the database and stores results, so the rules are testable without a database.
- **Effective-dated salaries.** `employee_salary_assignments` rows have `effective_from/effective_to`; revisions require approval and close the previous row.
- **Stored breakdowns.** Each `payroll_records` row snapshots employee details and keeps `payroll_earnings`, `payroll_deductions` and a `calculation_json` (LOP dates, tax computation, referenced items), so history never changes when masters change.
- **Integrity in the database.** Generated-column unique keys prevent two active runs for a month and two active records per employee per month; triggers make `audit_logs` append-only; all multi-step financial operations run in transactions.
- **Central approvals.** `approval_requests` + `approval_history` with a step list (`manager`, `hr`, `finance`, `payroll`, `salary`, `exit`). Modules register handlers (`onStep`, `onApproved`, `onRejected`). The manager step falls back to HR/Finance when an employee has no manager; nobody can approve their own request.
- **Permissions.** `roles`, `permissions`, `role_permissions`, `user_roles`. Every route checks permissions server-side; self-service routes check ownership; managers are limited to direct reports. Role permissions are editable (except Super Admin).
- **Sensitive data.** PAN, Aadhaar and bank account numbers are AES-256-GCM encrypted (`*_enc`) with only the last 4 characters stored in clear for masking.
- **Settings.** Defaults live in code (`services/payroll/config.ts`, `services/settings.ts`); overrides are JSON in `company_settings`, merged at read time.

## Main tables
companies, company_settings, users, roles, permissions, user_roles, role_permissions, employees, departments, designations,
work_schedules, employee_documents, employee_bank_accounts, salary_components, salary_structures, salary_structure_components,
employee_salary_assignments, salary_advances, payroll_runs, payroll_records, payroll_earnings, payroll_deductions,
payroll_adjustments, payslips, attendance_records, attendance_adjustments, leave_types, leave_balances, leave_requests,
holidays, reimbursements, reimbursement_receipts, contractors, contractor_payments, tax_declarations, tax_calculations,
compliance_records, letter_templates, generated_letters, approval_requests, approval_history, audit_logs, notifications,
sessions (created by the session store), schema_migrations.

## Adding a migration
Create `database/migrations/004_description.sql` and run `npm run db:migrate`. Never edit a migration that has already been applied on a real database.

## API conventions
- JSON over `/api/*`; errors are `{ error, fields? }` with proper HTTP status codes.
- Writes need the `X-CSRF-Token` header (token from `/api/auth/csrf`, `/api/auth/status`, `/api/auth/me` or login).
- Dates are `YYYY-MM-DD` strings (IST); money is decimal strings.
