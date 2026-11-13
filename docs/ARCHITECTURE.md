# PayOre architecture

## First release boundary

- One Frappe site and one business.
- Frappe Framework provides the app runtime, authentication, database access,
  and background services.
- Frappe HR provides the employee, attendance, leave, and payroll DocTypes and
  workflows.
- India Payroll provides the Indian statutory payroll extension.
- The `payore` app contains PayOre-specific presentation and extensions. It
  does not fork or replace the upstream apps.

## Components in this source package

- `payore/hooks.py`: app metadata, dependencies, app-screen branding, and CSS.
- `payore/api/dashboard.py`: authorized summary endpoint using Frappe's
  permission-aware `get_list` API.
- `payore/page/payore_dashboard/`: Desk overview page and responsive cards.
- `payore/public/`: supplied logo and brand color tokens.
- `tests/`: unit tests for summary aggregation and employee-role denial.

The summary exposes only counts and payroll totals. It does not return employee
names, salary slip rows, bank details, or personal information.

## Source and data ownership

The PayOre app source belongs in a separate private repository. Frappe,
Frappe HR, India Payroll, site configuration, database files, uploads, and
credentials remain outside that repository. Upstream applications are fetched
by Bench from their official repositories when the local Linux environment is
ready.

## Runtime boundary

This package is not a standalone web server. It must be installed into a
compatible Frappe bench and site. The release line is Frappe v16 and the
matching `version-16` branches of dependent apps; exact commits must be captured
when the bench is assembled, because release branches advance over time.
