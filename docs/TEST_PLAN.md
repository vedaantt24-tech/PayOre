# First local verification checklist

Run this after the app is installed on a disposable development site. Use only
dummy employee and payroll data.

## Dashboard

- [ ] HR Manager, Payroll Manager, and System Manager can open PayOre Overview.
- [ ] Employee role is denied access to the admin summary endpoint and page.
- [ ] Counts reflect saved Employee, Leave Application, and Attendance rows.
- [ ] Salary totals use submitted Salary Slip rows for the selected period.
- [ ] Draft and cancelled salary slips do not appear in submitted totals.
- [ ] Invalid or incomplete date ranges return a validation error.
- [ ] Restricted users cannot query salary totals by calling the API directly.
- [ ] The page shows an understandable message if an authorized query fails.

## Upstream workflows to verify before PayOre customization expands

- [ ] Employee creation and employee self-service access.
- [ ] Attendance and attendance correction.
- [ ] Leave application, approval, and balance updates.
- [ ] Payroll structure assignment and salary slip creation.
- [ ] India Payroll statutory settings and reports.
- [ ] Employee cannot view another employee's salary slip.
- [ ] Backup and restore on a dummy site.

This checklist is not evidence that any item has passed. Record each result
after it is run in the installed environment.
