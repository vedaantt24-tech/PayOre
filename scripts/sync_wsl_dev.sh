#!/usr/bin/env bash
set -Eeuo pipefail

# Copy the checked-out PayOre source into the existing local WSL bench,
# rebuild its assets, migrate the local site, and run the PayOre test suite.
# This is a development helper; do not point it at a production site.

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
BENCH_DIR="${PAYORE_BENCH_DIR:-$HOME/frappe-bench}"
SITE="${PAYORE_SITE:-payore.local}"
APP_SOURCE="$SOURCE_DIR/payore"
APP_TARGET="$BENCH_DIR/apps/payore"

if [[ ! -d "$BENCH_DIR/sites/$SITE" ]]; then
	echo "Frappe site not found: $BENCH_DIR/sites/$SITE" >&2
	exit 1
fi

if ! grep -Fxq "payore" "$BENCH_DIR/sites/apps.txt"; then
	echo "PayOre is not registered in this bench. Install the app before syncing." >&2
	exit 1
fi

if [[ ! -d "$APP_SOURCE" || ! -d "$APP_TARGET/payore" ]]; then
	echo "PayOre source or installed app package is missing." >&2
	exit 1
fi

echo "Syncing PayOre source to $APP_TARGET"
mkdir -p "$APP_TARGET/payore"
cp -a "$APP_SOURCE/." "$APP_TARGET/payore/"
cp "$SOURCE_DIR/README.md" "$SOURCE_DIR/pyproject.toml" "$SOURCE_DIR/setup.py" "$APP_TARGET/"

cd "$BENCH_DIR"
bench build --app payore
bench --site "$SITE" migrate

OLD_ALLOW_TESTS="$(python -c 'import json,sys; print(str(json.load(open(sys.argv[1])).get("allow_tests", False)).lower())' "$BENCH_DIR/sites/$SITE/site_config.json")"
bench --site "$SITE" set-config allow_tests true
restore_test_setting() {
	status=$?
	trap - EXIT
	bench --site "$SITE" set-config allow_tests "$OLD_ALLOW_TESTS" >/dev/null || true
	if [[ "$OLD_ALLOW_TESTS" == "false" ]]; then
		echo "Restored allow_tests=false"
	fi
	exit "$status"
}
trap restore_test_setting EXIT

bench --site "$SITE" run-tests --app payore
