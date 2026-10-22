#!/usr/bin/env bash
# Runs the Maestro flows (ADR-0071) on the connected Android emulator against the stack of
# integration_test/stack.sh (already up), as the CI job mobile-flows does. Run from apps/mobile.
# FLUTTER selects the SDK (`fvm flutter` locally, plain `flutter` in CI); MAESTRO the CLI
# (scripts/ci/install-maestro.sh). Reports and screenshots of failed steps go to build/maestro.
#
# The app talks to the API at 10.0.2.2, the emulator's address of the host: the emulated network,
# which airplane mode cuts (S0-6). `adb reverse`, as integration_test/run-android.sh uses, goes
# through adb and would keep working in airplane mode. Photo upload links are signed for
# localhost:<s3 port> (stack.sh), so that port alone goes through `adb reverse`. An emulator only:
# a phone has no 10.0.2.2.
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a flutter <<<"${FLUTTER:-fvm flutter}"
maestro="${MAESTRO:-maestro}"
out=build/maestro

defines=integration_test/stack.json
value() { jq -r ".$1" "$defines"; }
port="$(value API_BASE_URL | sed -E 's#.*:([0-9]+)$#\1#')"
s3_port="$(value E2E_S3_PORT)"

adb reverse "tcp:$s3_port" "tcp:$s3_port"
"${flutter[@]}" build apk --debug --dart-define="API_BASE_URL=http://10.0.2.2:$port"
adb install -r build/app/outputs/flutter-apk/app-production-debug.apk

# ANDROID_SERIAL (the self-hosted runner, integration_test/emulator.sh) picks the emulator when a
# phone is plugged in too.
device=()
[ -n "${ANDROID_SERIAL:-}" ] && device=(--device "$ANDROID_SERIAL")

rm -rf "$out"
mkdir -p "$out"
export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
# The first start installs Maestro's driver on a weak emulator (2 cores, RFC-4 principle 8).
export MAESTRO_DRIVER_STARTUP_TIMEOUT="${MAESTRO_DRIVER_STARTUP_TIMEOUT:-180000}"
status=0
"$maestro" ${device[@]+"${device[@]}"} test maestro \
  --format junit --output "$out/report.xml" --test-output-dir "$out" \
  -e APP_ID=io.octomatica.sfa \
  -e "API_URL=http://127.0.0.1:$port" \
  -e "FIELD_EMAIL=$(value E2E_FIELD_EMAIL)" \
  -e "ADMIN_EMAIL=$(value E2E_ADMIN_EMAIL)" \
  -e "PASSWORD=$(value E2E_PASSWORD)" \
  -e "PROJECT_NAME=$(value E2E_PROJECT_NAME)" \
  -e "PROJECT_ID=$(value E2E_PROJECT_ID)" \
  -e "OUTLET_ID=$(value E2E_OUTLET_ID)" || status=$?

# What the screen held when a step failed, from the hierarchy Maestro keeps with that step: id,
# text and accessibility text of each element. The CI log shows it without the artifact.
if [ "$status" -ne 0 ]; then
  find "$out" -name 'commands-*.json' -print0 | while IFS= read -r -d '' f; do
    jq -e 'any(.[]; .metadata.status == "FAILED")' "$f" >/dev/null 2>&1 || continue
    echo "::group::Screen at the failed step: $(basename "$f" .json)"
    jq -r '[.[] | select(.metadata.status == "FAILED")] | last | .. | objects
      | select(has("attributes")) | .attributes
      | [.["resource-id"], .text, .accessibilityText] | map(. // "")
      | select(any(. != "")) | join(" | ")' "$f" || true
    echo "::endgroup::"
  done
fi
exit "$status"
