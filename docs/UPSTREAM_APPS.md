# Upstream application boundaries

| Application | Responsibility | Source handling |
| --- | --- | --- |
| Frappe Framework | Runtime, authentication, database, APIs, permissions, background jobs | Retrieved by Bench from `frappe/frappe` |
| ERPNext | Core company/accounting dependencies used by the selected HRMS stack | Retrieved by Bench from `frappe/erpnext` |
| Frappe HR | Employee, attendance, leave, payroll and HR workflows | Retrieved by Bench from `frappe/hrms` |
| India Payroll | India-specific statutory payroll extensions and reports | Retrieved by Bench from `frappe/india-payroll` |
| PayOre | PayOre brand, dashboard, and future project-specific extensions | This archive; later kept in a separate private repository |

The upstream repositories are intentionally not copied into this ZIP. Their
own version histories and license notices should remain intact. Bench can fetch
the selected compatible releases from their official repositories during the
Ubuntu setup stage.
