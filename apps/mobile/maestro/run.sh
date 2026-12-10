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
port="$(value SFA_API_BASE_URL | sed -E 's#.*:([0-9]+)$#\1#')"
s3_port="$(value E2E_S3_PORT)"

adb reverse "tcp:$s3_port" "tcp:$s3_port"
"${flutter[@]}" build apk --debug --dart-define="SFA_API_BASE_URL=http://10.0.2.2:$port"
adb install -r build/app/outputs/flutter-apk/app-production-debug.apk

# The picture of S2-9 (flows/05_gallery_photo.yaml) goes to the shared storage and the media index
# by adb, and its row of the index goes to the log: a failed flow shows whether the picture was
# there. The owner's emulator keeps the copies of earlier runs: the same file each time.
shelf=/sdcard/Download/maestro-shelf.jpg
adb push maestro/media/maestro-shelf.jpg "$shelf" >/dev/null
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file://$shelf" >/dev/null
for _ in $(seq 20); do
  indexed="$(adb shell content query --uri content://media/external/images/media \
    --projection _display_name:date_modified --where "_display_name=\'maestro-shelf.jpg\'" || true)"
  case "$indexed" in *Row:*) break ;; esac
  sleep 1
done
echo "media index: ${indexed:-nothing}"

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
  -e "PLATFORM_EMAIL=$(value E2E_PLATFORM_EMAIL)" \
  -e "PASSWORD=$(value E2E_PASSWORD)" \
  -e "PROJECT_NAME=$(value E2E_PROJECT_NAME)" \
  -e "PROJECT_ID=$(value E2E_PROJECT_ID)" \
  -e "OUTLET_ID=$(value E2E_OUTLET_ID)" || status=$?

# What the screen held when a step failed: Maestro keeps the hierarchy of that step in
# screen-hierarchy/ of the flow's directory. Id, text and accessibility text of each element go to
# the CI log, readable without the artifact.
if [ "$status" -ne 0 ]; then
  find "$out" -path '*screen-hierarchy/*.json' -print0 | sort -z | while IFS= read -r -d '' f; do
    echo "::group::Screen at a failed step: ${f#"$out"/}"
    jq -r '.. | objects | select(has("attributes")) | .attributes
      | [.["resource-id"], .text, .accessibilityText] | map(. // "")
      | select(any(. != "")) | join(" | ")' "$f" || true
    echo "::endgroup::"
  done
fi
exit "$status"
