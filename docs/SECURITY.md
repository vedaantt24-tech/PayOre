# Security notes

- The admin summary endpoint is not guest-enabled.
- It checks for an HR/payroll administrator role and separately checks read
  access to each source DocType.
- Dashboard data is queried with `frappe.get_list`, which applies the current
  user's record permissions.
- Employee-facing access to other employees' pay slips is not added by this
  package. Configure and verify Frappe HR's employee self-service roles on the
  server before using real records.
- Do not add credentials, site configuration, database dumps, uploaded
  documents, or employee/payroll data to Git.
- Use HTTPS, supported dependencies, restricted administrator access, backups,
  and tested restoration for any production deployment.

The source package has not undergone a security review or runtime test. Do not
use it with real employee or salary records until permission behavior has been
validated in the installed site.
