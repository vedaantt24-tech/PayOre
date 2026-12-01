# PayOre
PayOre is a single-business HR and payroll application built as a custom Frappe
The Payroll app for one Indian business, built on the official Frappe, ERPNext,
Frappe HR, and India Payroll apps.
The target deployment uses one Indian company and one Frappe site.

## Current state

The local development site is `payore.local` in Ubuntu 24.04 on WSL 2. It has
Frappe 16.55.0, ERPNext 16.54.0, Frappe HR 16.52.0, India Payroll 16.1.0, and
PayOre installed. The local `/login` endpoint responds successfully. The
current PayOre slice contains role-aware admin and employee landing pages,
permission-filtered dashboard APIs, logo/theme assets, and tests. Browser
verification of each role and real payroll workflows remains pending.

This is application source, not a self-contained install bundle. A working
Frappe bench with MariaDB, Redis, and the upstream apps is required.

## Product boundaries

- One company, one local Frappe site for the first release.
- Keep upstream HR and statutory payroll records in their upstream apps.
- Put PayOre-specific user experience and business rules in this repository.
- Enforce employee and salary access on the server.
- Use dummy records during development; never commit employee or payroll data.
- No paid API keys or paid services are required by the source code.

## Brand

The UI uses off-white `#F7F5EF`, sage `#9CAF88`, tomato `#E8412C`, charcoal
`#1F2933`, and white. The supplied logo is `payore/public/images/payore-logo.jpeg`.

## Run locally

Open Ubuntu and start the bench:

```bash
cd ~/frappe-bench
bench start
```

Then open `http://localhost:8000`. Local credentials are stored outside this
repository. Do not put them in Git, screenshots, or issue reports.

To copy your current source edits into the WSL app, rebuild assets, migrate the
local site, and run the PayOre tests, execute from Ubuntu:

```bash
bash /mnt/c/Users/yash/OneDrive/Documents/Codex/2026-11-10/files-pasted-by-the-user-master/payore/scripts/sync_wsl_dev.sh
```

The script targets only `payore.local` by default and restores the site's
previous `allow_tests` setting, including when the test command fails.

## Run the app tests

From the Ubuntu bench directory:

```bash
cd ~/frappe-bench
bench --site payore.local run-tests --app payore
```

The test runner requires `allow_tests` enabled for this development site. If
the runner says testing is disabled, enable it only for the test run and set it
back to false afterward:

```bash
bench --site payore.local set-config allow_tests true
bench --site payore.local run-tests --app payore
bench --site payore.local set-config allow_tests false
```

## Progress and deployment

See [`docs/STATUS.md`](docs/STATUS.md) for verified work and remaining
milestones. Local development is zero-cost; public hosting of the complete
Frappe stack requires a computer/server that stays online or a hosting plan.
GitHub stores source code and does not host the Frappe application/database.
=======
The Payroll app
>>>>>>> origin/main
