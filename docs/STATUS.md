# PayOre progress tracker

Last updated: 2026-12-01

**Overall estimate: 30%.** The local platform and first portal slice are in
place. PayOre is not a complete payroll product or ready for real payroll.

## Completed

- [x] WSL 2 Ubuntu 24.04 and a local Frappe Bench are installed.
- [x] Local site `payore.local` exists and its login endpoint responds HTTP
  200 when the development server is running.
- [x] The site has Frappe 16.55.0, ERPNext 16.54.0, Frappe HR 16.52.0,
  India Payroll 16.1.0, and PayOre installed.
- [x] PayOre has separate Admin and Employee portal destinations.
- [x] Admin summary API reads current HR/payroll records through permission-
  checked list queries.
- [x] Admin payroll action and workspace links follow Frappe create/read/report
  permissions, so finance users do not see actions they cannot use.
- [x] Employee dashboard API finds the signed-in user's active Employee row
  and filters attendance and submitted payslips to that employee.
- [x] The supplied PayOre logo and requested off-white, sage, tomato, charcoal,
  and white brand palette are included.
- [x] Urdu is filtered from the PayOre language selector.
- [x] The initial API and portal tests are in the app source.
- [x] All seven PayOre Frappe tests pass on the local site; test mode was
  returned to `false` afterward.
- [x] Added and ran `scripts/sync_wsl_dev.sh` to sync source, build assets,
  migrate the local site, and run tests; all seven passed.
- [x] The local login and PayOre login JavaScript, theme CSS, and logo asset
  each return HTTP 200.
- [x] No paid API keys or paid external services are configured.

## Current work / next verification

- [ ] Check Admin, Finance, and Employee role routing and dashboard permissions
  in the browser with separate dummy accounts.
- [x] Created local Git commit `9c67a76` in the existing PayOre repository.
- [ ] Configure a private GitHub remote/account and push. No remote is
  configured, so nothing has been pushed.
- [ ] Choose zero-cost deployment: local self-hosting keeps runtime/data on the
  owner's machine; public hosting still needs an always-on machine or a free
  host that supports persistent MariaDB/Redis and background workers.

## Product work still pending

- [ ] Configure and verify salary structures, payroll runs, off-cycle pay,
  holds, bonuses, revisions, arrears, bulk changes, and loss-of-pay handling.
- [ ] Verify current Indian TDS, EPF, ESIC, and Maharashtra PT rules against
  official sources and validate calculations using dummy employee records.
- [ ] Build and verify payslip, tax declaration, statutory report, and Form 16
  workflows appropriate to the current tax year.
- [ ] Complete leave, attendance, reimbursements, onboarding, employee
  documents, exit settlement, and exports using upstream records.
- [ ] Review roles, confidential-field access, audit trails, backup/restore,
  migrations, and security behavior.
- [ ] Prepare release and deployment automation after the core product works.

## Local access and data

- URL: `http://localhost:8000`
- Local login credentials are stored outside this repository.
- No real employee or payroll information is stored in the source repository.
- Public Git hosting stores code; it does not run Frappe, MariaDB, or Redis.
