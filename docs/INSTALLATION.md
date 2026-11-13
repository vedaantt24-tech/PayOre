# Local installation boundary

This ZIP contains the PayOre app source. It does not bundle Frappe Framework,
Frappe HR, India Payroll, MariaDB, Redis, or a site database. Those components
must be installed in Ubuntu under WSL 2 before the app can run.

## Supported development direction

Use Ubuntu 24.04 in WSL 2 and a Frappe v16 bench. The current Frappe v16
installation guide lists Python 3.14, Node.js 24, MariaDB 11.8, Redis/Valkey,
and Yarn among the prerequisites. Check the guide again when installing in
case upstream requirements have changed.

Official guide: <https://docs.frappe.io/framework/user/en/installation>

After Ubuntu is available, run the read-only environment inventory from the
PayOre source directory:

```bash
bash scripts/wsl_preflight.sh
```

It reports Ubuntu version, available resources, and installed tool versions.
It does not install packages or modify services. Frappe v16 currently lists
Ubuntu 24.04+, MariaDB 11.8, Python 3.14, Node.js 24, Redis/Valkey 6+, Yarn
1.22+, and pip 25.3+ as prerequisites; see the official guide before setup.

## Candidate upstream release set (checked 2026-11-10)

The following exact tags satisfy the dependency ranges declared by their
upstream package metadata. They are a reproducible candidate set; successful
Bench installation, migration, and workflow verification are still required
before treating the stack as validated. See [COMPATIBILITY.md](COMPATIBILITY.md)
for the release references and constraints.

| Component | Tag |
| --- | --- |
| Frappe Framework | `v16.55.0` |
| ERPNext | `v16.54.0` |
| Frappe HR | `v16.52.0` |
| India Payroll | `v16.1.0` |

## Add the upstream applications

Inside the bench directory in Ubuntu, Bench can retrieve the official app
source directly, so there is no need to download ZIP files in a browser:

```bash
bench get-app --branch v16.54.0 https://github.com/frappe/erpnext
bench get-app --branch v16.52.0 https://github.com/frappe/hrms
bench get-app --branch v16.1.0 https://github.com/frappe/india-payroll
```

Create the bench with Frappe `v16.55.0` and verify that all four repositories
are checked out at the listed tags before creating the site. Do not substitute
moving branch names for these pins during the initial compatibility check.

## Add PayOre

The custom app should be added to the bench from its private Git repository
once that repository is created, using `bench get-app` with the agreed
version-16 branch. The source in this archive is the initial repository
content. Do not commit site files, credentials, employee records, or salary
data.

After adding the app to a bench, create one local site and install ERPNext,
Frappe HR, India Payroll, then PayOre. Use a dummy company and dummy employee
records for initial validation. Exact commands will be provided after the WSL
and bench prerequisites are confirmed.

## Run the included tests

These are Frappe test-runner tests, not standalone VS Code tests. Once PayOre is
installed on a development site, run from the bench directory:

```bash
bench --site payore.localhost run-tests --app payore
```

The tests have not been run in this environment because no Frappe bench or
Ubuntu distribution is installed here.
