# Upstream compatibility record

Checked 2026-11-10. These are candidate upstream release tags for the initial
single-company development stack. Declared version ranges are compatible; this
does not replace installation, migration, and workflow verification on the
user's WSL environment.

| Component | Pinned release | Declared relevant dependency range |
| --- | --- | --- |
| Frappe Framework | [`v16.55.0`](https://github.com/frappe/frappe/releases/tag/v16.55.0) | Python `>=3.14,<3.15` |
| ERPNext | [`v16.54.0`](https://github.com/frappe/erpnext/releases/tag/v16.54.0) | Frappe `>=16.55.0,<17.0.0` |
| Frappe HR | [`v16.52.0`](https://github.com/frappe/hrms/releases/tag/v16.52.0) | Frappe and ERPNext `>=16.50.0,<17.0.0` |
| India Payroll | [`v16.1.0`](https://github.com/frappe/india-payroll/releases/tag/v16.1.0) | Frappe, ERPNext, and HRMS `>=16.0.0,<17.0.0` |

## Install pins

Create the bench on Frappe `v16.55.0`, then fetch the app tags shown above.
The install guide is maintained upstream at
<https://docs.frappe.io/framework/user/en/installation> and should be checked
again when the local install begins because OS and package prerequisites can
change.

After fetching, record the actual commits with `git -C apps/<app> rev-parse
HEAD`. Run Bench installation and migrations on a disposable development site,
then exercise employee, attendance, leave, payroll, and payslip workflows with
dummy data. Only after those checks should this set be called verified.
