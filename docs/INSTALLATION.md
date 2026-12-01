# Local development and deployment

## Current local environment

The working development environment is Ubuntu 24.04 under WSL 2. The existing
bench is `~/frappe-bench`; the development site is `payore.local`. Installed
apps are Frappe 16.55.0, ERPNext 16.54.0, Frappe HR 16.52.0, India Payroll
16.1.0, and PayOre 0.0.1.

Start the local site from Ubuntu:

```bash
cd ~/frappe-bench
bench start
```

Open `http://localhost:8000` in a browser on Windows. Local credentials remain
outside this repository. Do not commit credentials or site data.

## Sync, build, and verify PayOre changes

The development helper copies the source package and metadata into the existing
bench, builds PayOre assets, migrates the local site, and runs the PayOre test
suite. It restores the site's previous `allow_tests` setting on completion or
failure.

```bash
bash /mnt/c/Users/yash/OneDrive/Documents/Codex/2026-11-10/files-pasted-by-the-user-master/payore/scripts/sync_wsl_dev.sh
```

It can be pointed at another local bench/site with `PAYORE_BENCH_DIR` and
`PAYORE_SITE`, but must only be used on a development site.

## Upstream compatibility pins

The local bench currently uses these versions:

| App | Version |
| --- | --- |
| Frappe Framework | `16.55.0` |
| ERPNext | `16.54.0` |
| Frappe HR | `16.52.0` |
| India Payroll | `16.1.0` |

Keep upstream apps on their official repositories and maintain PayOre as a
separate app. Do not commit upstream source modifications into the PayOre
repository. Before upgrading, review each app's official compatibility
requirements, test on a database backup, then rerun migrations and tests.

## Git and hosting

The PayOre source has a local Git repository and commit `9c67a76`, but no remote
is configured yet. After creating a private GitHub repository, add it as
`origin` and push the `main` branch. Never include `sites/`, credentials,
employee documents, or salary records.

GitHub can host the source repository at no charge, but it does not run this
Frappe application or provide its MariaDB/Redis services. [GitHub Pages is
static-site hosting](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)
and cannot host this Frappe backend. Frappe production deployments rely on
services such as MariaDB/PostgreSQL, Redis workers, and process management
([Frappe background services](https://docs.frappe.io/framework/user/en/bench/resources/background-services),
[production setup](https://docs.frappe.io/framework/user/en/production-setup)).

The current setup has no hosting bill because it runs locally on the owner's
computer. As of 2026-12-01, Render's free web filesystem is ephemeral and its
free Postgres databases expire after 30 days; that is not suitable for
persistent payroll records ([Render free-instance limits](https://render.com/docs/free)).
Public no-hosting-fee access would mean self-hosting on a computer that stays
online, which still uses electricity and internet service. Do not expose the
development server publicly or use it for real payroll; the security, backup,
and production deployment review remains pending.
