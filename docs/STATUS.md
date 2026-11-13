# PayOre progress tracker

Last updated: 2026-11-12

**Current phase: 2 of 6 — install the original Frappe stack.** Windows has
restarted, Ubuntu 24.04.5 is installed under WSL2, and the Linux user has been
created. The compatible runtime, MariaDB, Redis, and Bench CLI are installed.
The pinned Frappe source and Python dependencies are present, but Bench init
stopped during Yarn package fetching. Resume it with the supplied script before
fetching ERPNext, Frappe HR, and India Payroll.

## 1. Windows and WSL setup

- [x] Record host hardware: Intel Core 5 210H, 16 GB RAM, 64-bit Windows,
  NVIDIA GeForce RTX 4050 Laptop GPU, and 347.4 GB free on C:.
- [x] User output reported WSL runtime installation and VirtualMachinePlatform
  enablement succeeded.
- [x] Restart Windows after enabling the optional platform feature.
- [x] Install Ubuntu 24.04 LTS; `wsl --list --verbose` shows `Ubuntu-24.04`,
  state `Stopped`, version `2`.
- [x] Complete Ubuntu first launch and create its Linux user (password stays
  private; do not share it).
- [x] Run `scripts/wsl_preflight.sh` inside Ubuntu. It reports Ubuntu 24.04
  x86_64, 12 CPU threads, 7.6 GiB available memory, 955 GiB Linux filesystem
  free, and Git 2.43.0.
- [x] Refresh Ubuntu package indexes using the temporary local apt bridge after
  WSL's direct large HTTPS downloads failed.
- [x] Install Ubuntu build dependencies and Redis 7.0.15 (the Frappe guide's
  Redis 6+ requirement is met).
- [x] Configure the official MariaDB 11.8 repository using its SHA-256
  verified signing key; install MariaDB 11.8.9 and confirm SQL responds.
- [x] Start MariaDB and Redis under WSL systemd; verified both services active
  and Redis returns `PONG`.
- [x] Install uv 0.13.7, CPython 3.14.10, Node.js 24.22.2/npm 11.19.1, and
  Yarn 1.22.22.
- [x] Install Frappe Bench CLI 5.31.1 with uv.
- [x] Install the Frappe Bench CLI and its free Python tool environment.
- [x] Fetch Frappe v16.55.0 from the official repository at commit
  `90c8b61afd60ee49f982ca1a9751008e4ae1e24c`; install its Python dependencies
  into the partial bench environment.
- [ ] Finish Bench initialization and Yarn package installation, then fetch
  ERPNext, Frappe HR, and India Payroll from their official repositories.

The refreshed preflight confirms Ubuntu 24.04 x86_64, uv 0.13.7, Python
3.14.10, Node 24.22.2/npm 11.19.1, Yarn 1.22.22, MariaDB 11.8.9, and Redis
7.0.15. SQL responds and Redis returns `PONG`; both services are active under
WSL systemd. `uv tool list` confirms Bench CLI 5.31.1 is installed. Bench init
created its folder and Python environment, and Frappe's Python dependencies
installed. Yarn could not fetch frontend packages directly from WSL, so
initialization remains incomplete and `sites/apps.txt` and a development site
do not exist yet. The interrupted command also left a temporary Yarn lock URL
rewrite; it has been restored byte-for-byte from the pinned upstream checkout.

To resume from the current partial state, open Windows PowerShell and run:

```powershell
wsl.exe -d Ubuntu-24.04 -u beyonder24 --exec bash /mnt/c/Users/yash/OneDrive/Documents/Codex/2026-11-10/files-pasted-by-the-user-master/work/resume_frappe_bench.sh
```

The script temporarily runs the local free-download bridge, reinstalls the
existing Frappe app, answers only the two expected Bench prompts, restores the
original lockfile on exit, and prints `bench version` if successful. No
password, API key, subscription, or paid service is used.

## 2. Original Frappe stack

- [ ] Install Frappe Bench and required system packages in Ubuntu.
- [ ] Create a bench pinned to the candidate Frappe v16 release set in
  `COMPATIBILITY.md`.
- [ ] Install ERPNext, Frappe HR, and India Payroll from their official repos.
- [ ] Create a local development site, install the apps, and run migrations.
- [ ] Verify attendance, leave, payroll, payslip, and reports with dummy data.

The release set is checked against declared dependency ranges only. It is not
considered compatible until installation, migrations, and workflows pass.

## 3. PayOre app

- [x] Create the starter Frappe app shell, branding assets, dashboard API/page,
  and initial dashboard permission tests.
- [x] Record architecture, security, installation, and statutory review notes.
- [ ] Install the separate PayOre app into the verified bench.
- [ ] Run the Frappe test suite and fix integration issues.
- [ ] Implement and verify the complete single-company HR/payroll scope using
  actual persisted records and server-enforced permissions.
- [ ] Review current official Indian statutory rules before configuring rates.

The starter tests are present but have not been run because Bench init is
incomplete and no site exists yet.

Latest resume attempt timed out while fetching the PyPI index for
`pydantic-core`. The temporary bridge now streams PyPI index responses instead
of buffering them, and the resume script allows a longer uv HTTP timeout.
Rerun the same PowerShell command to continue the partial install; no reset or
reinstall of Ubuntu is needed.

## 4. Version control and GitHub

- [x] Initialize a local Git repository on `main`; source files are staged.
- [ ] Configure the intended commit author identity and create the first
  commit.
- [ ] Create or select the PayOre GitHub repository and add its remote.
- [ ] Push only reviewed source; keep credentials and employee/payroll data
  out of Git.

No GitHub push has been made.

## 5. Quality and release

- [ ] Test payroll calculations, attendance/leave workflows, reports, and
  confidential-data permissions against the database.
- [ ] Prepare repeatable automated tests and deployment automation.
- [ ] Prepare backups, restore checks, monitoring, and production deployment.

## Current workspace artifacts

- `scripts/wsl_preflight.sh` is a read-only environment inventory; it does not
  install packages or change services.
- `COMPATIBILITY.md` records the candidate upstream release pins and sources.
- `PayOre_Source_Package_v0.1.zip` is a source archive, not a complete or
  tested payroll system.
