#!/usr/bin/env bash
# Runs the integration tests on the connected Android device or emulator against the stack of
# integration_test/stack.sh (already up). Run from apps/mobile. FLUTTER selects the SDK
# (`fvm flutter` locally, plain `flutter` in CI).
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a flutter <<<"${FLUTTER:-fvm flutter}"

port="$(jq -r '.API_BASE_URL' integration_test/stack.json | sed -E 's#.*:([0-9]+)$#\1#')"
# The app calls http://localhost:<port> on the device: forward it to the API on the host.
adb reverse "tcp:$port" "tcp:$port"
"${flutter[@]}" test integration_test --dart-define-from-file=integration_test/stack.json
