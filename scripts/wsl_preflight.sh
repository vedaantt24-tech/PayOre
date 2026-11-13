#!/usr/bin/env bash
# Read-only inventory for PayOre WSL/Frappe setup. Does not install or change anything.
set -u
green='\033[0;32m'
yellow='\033[0;33m'
reset='\033[0m'
pass() { printf "${green}[OK]${reset} %s\n" "$1"; }
note() { printf "${yellow}[CHECK]${reset} %s\n" "$1"; }
printf 'PayOre WSL preflight (read-only)\n\n'
if [[ -r /etc/os-release ]]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  printf 'OS: %s %s (%s)\n' "${NAME:-unknown}" "${VERSION_ID:-unknown}" "$(uname -m)"
  if [[ "${ID:-}" == ubuntu ]]; then
    version="${VERSION_ID:-0}"
    if [[ "$version" =~ ^([0-9]+)\.([0-9]+) ]]; then
      major="${BASH_REMATCH[1]}"
      minor="${BASH_REMATCH[2]}"
      if (( major > 24 || (major == 24 && minor >= 4) )); then
        pass 'Ubuntu meets the Frappe guide minimum (24.04+)'
      else
        note 'Frappe v16 guide recommends Ubuntu 24.04 or newer'
      fi
    else
      note 'Could not parse Ubuntu release version'
    fi
  else
    note 'Expected Ubuntu for this setup'
  fi
else
  note 'Missing /etc/os-release; run this inside Ubuntu/WSL'
fi
printf '\nResources:\n'
printf 'CPU threads: %s\n' "$(getconf _NPROCESSORS_ONLN 2>/dev/null || printf unknown)"
if [[ -r /proc/meminfo ]]; then
  awk '/MemTotal:/ { printf "Memory: %.1f GiB\n", $2 / 1048576 }' /proc/meminfo
fi
df -h "$HOME" 2>/dev/null | awk 'NR == 1 || NR == 2 { print "Disk: " $0 }'
printf '\nFrappe toolchain inventory:\n'
show_version() {
  label="$1"
  shift
  if command -v "$1" >/dev/null 2>&1; then
    output="$("$@" 2>&1 | head -n 1 | tr -d '\r')"
    pass "$label: ${output:-installed}"
  else
    note "$label: not found"
  fi
}
show_version 'Git' git --version
show_version 'Python default' python --version
show_version 'Python 3' python3 --version
show_version 'uv' uv --version
show_version 'pip' pip --version
show_version 'Node.js' node --version
show_version 'npm' npm --version
show_version 'Yarn' yarn --version
show_version 'MariaDB client' mariadb --version
show_version 'Redis server' redis-server --version
show_version 'Frappe Bench' bench --version
printf '\nReference: https://docs.frappe.io/framework/user/en/installation\n'
printf 'This inventory is not an installation or compatibility test.\n'

