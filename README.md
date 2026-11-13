# PayOre

PayOre is the custom Frappe application for a single-business HR and payroll
deployment. It is designed to extend Frappe HR and India Payroll without
copying or replacing their source code.

## Source-first status

This is a source package for the PayOre Frappe app. It includes the app
metadata, logo/theme assets, an HR/payroll admin overview page, and a
permission-checked API that reads current records. It is not a complete
installation bundle and does not run by itself. A compatible Frappe bench,
Frappe HR, India Payroll, MariaDB, and Redis are needed to install and exercise
it. The WSL environment is not yet ready, so integration has not been verified.

## Product boundaries

- One company and one Frappe site for the first release.
- Employee, attendance, leave, and payroll records use Frappe HR's data model
  where suitable.
- India statutory payroll uses India Payroll's implementation and settings.
- PayOre-specific behavior belongs in this app.
- Payroll calculations and employee access must be enforced on the server.
- Payroll figures on the PayOre Overview page are read from submitted Salary
  Slip records and are visible only to System Manager, HR Manager, and Payroll
  Manager roles with read permission on the source DocTypes.
- Use dummy employee and salary data during development.

## Brand direction

The initial visual tokens are based on the supplied PayOre logo: deep navy,
cyan, blue, violet, and white. The logo is stored at
`payore/public/images/payore-logo.jpeg`. Desk-wide styling will be applied
incrementally after the original Frappe HR interface is available to inspect.

## Development sequence

1. Finish Ubuntu/WSL setup.
2. Install and verify compatible Frappe, Frappe HR, and India Payroll releases.
3. Integrate this app into a bench and install it on a local site.
4. Confirm the dashboard against seeded dummy records and permissions.
5. Add further PayOre features in small, reviewable increments.
6. Verify workflows and permissions against real database records before any
   production use.

See `docs/` for the installation boundary, architecture, security notes, and
India payroll compliance review requirements.
