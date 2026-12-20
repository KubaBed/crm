#!/usr/bin/env bash
set -u
cd "$(dirname "$0")/.." || exit 1
export PATH="$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
export TURBO_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1 CRM_TELEMETRY_DISABLED=1 TURBO_UI=false

if ! command -v bun >/dev/null || [ ! -d node_modules ]; then
	echo "check: bun or node_modules is missing. Run: bun install"
	exit 3
fi

failed=()
log=$(mktemp)
trap 'rm -f "$log"' EXIT
run() {
	local name=$1
	shift
	if "$@" >"$log" 2>&1; then
		echo "ok: $name"
	else
		echo "== $name"
		tail -n 60 "$log"
		failed+=("$name")
	fi
}

run check-types bun run check-types --output-logs=errors-only
run lint bun run lint --output-logs=errors-only
run lint:slop bun run lint:slop

skipped=""
if [ -f .env ] && (exec 3<>/dev/tcp/localhost/5432) 2>/dev/null; then
	run test bun run test --output-logs=errors-only
else
	run "test without database" bun run test --output-logs=errors-only \
		--filter=app --filter=@crm/db --filter=@crm/env --filter=@crm/validation
	skipped="api, agent, @crm/auth, @crm/telemetry (no .env or local Postgres is off; CI runs them)"
fi

echo
[ -n "$skipped" ] && echo "SKIPPED: $skipped"
if [ ${#failed[@]} -gt 0 ]; then
	printf 'FAILED: %s\n' "${failed[@]}"
	exit 1
fi
echo "PASSED"
