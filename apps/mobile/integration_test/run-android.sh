#!/usr/bin/env bash
# Runs the integration tests on the connected Android device or emulator against the stack of
# integration_test/stack.sh (already up). Run from apps/mobile. FLUTTER selects the SDK
# (`fvm flutter` locally, plain `flutter` in CI).
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a flutter <<<"${FLUTTER:-fvm flutter}"

port="$(jq -r '.SFA_API_BASE_URL' integration_test/stack.json | sed -E 's#.*:([0-9]+)$#\1#')"
s3_port="$(jq -r '.E2E_S3_PORT' integration_test/stack.json)"
# The app calls http://localhost:<port> on the device: forward it to the API on the host, and the
# photo storage port of the upload links (task 1.8).
adb reverse "tcp:$port" "tcp:$port"
adb reverse "tcp:$s3_port" "tcp:$s3_port"
# ANDROID_SERIAL (the self-hosted runner, integration_test/emulator.sh) picks the emulator when a phone
# is plugged in too; adb reads it itself, flutter needs it as the device.
device=()
[ -n "${ANDROID_SERIAL:-}" ] && device=(-d "$ANDROID_SERIAL")
if ! "${flutter[@]}" test ${device[@]+"${device[@]}"} integration_test/all_test.dart --dart-define-from-file=integration_test/stack.json; then
  # A crash of the app shows only as "Connection closed" in the test output: the device log says why.
  echo "::group::Device log of the failed run (errors, flutter, WorkManager)"
  adb logcat -d -v time '*:E' 'flutter:V' 'WM-WorkerWrapper:V' 'BackgroundWorker:V' | tail -400 || true
  echo "::endgroup::"
  exit 1
fi
