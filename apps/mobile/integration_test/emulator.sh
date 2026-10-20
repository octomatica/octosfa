#!/usr/bin/env bash
# Boots and stops the Android emulator of the mobile integration tests on a machine that has the SDK
# and an AVD already: the owner's Mac or Linux machine as the runner of the CI job mobile-it (infra/CLAUDE.md), or any
# machine locally. GitHub's runner boots its emulator with android-emulator-runner instead.
#
#   integration_test/emulator.sh start   # boots $MOBILE_IT_AVD (default sfa-it-29) from a clean state
#   integration_test/emulator.sh stop
#
# The emulator listens on $MOBILE_IT_EMULATOR_PORT (default 5584, away from 5554 of the first
# emulator anyone else on the machine starts), so its serial is emulator-5584 (ANDROID_SERIAL in the
# CI job): adb talks to it, never to a phone or to another user's emulator.
set -euo pipefail

avd="${MOBILE_IT_AVD:-sfa-it-29}"
port="${MOBILE_IT_EMULATOR_PORT:-5584}"
serial="emulator-$port"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$sdk" ]; then
  echo "::error::ANDROID_HOME is not set" >&2
  exit 1
fi
emulator="$sdk/emulator/emulator"
adb="$sdk/platform-tools/adb"
log="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/mobile-it-emulator.log"
boot_seconds=180

running() {
  "$adb" devices | grep -q "^${serial}[[:space:]]"
}

start() {
  stop
  # -wipe-data: every run starts on a clean device, as on GitHub's runner; -no-snapshot: no quick
  # boot state is read or written; -cores 2 -memory 3072: a weak device whatever the AVD says
  # (RFC-4 principle 8, S2-UI1). Same options as the CI job on GitHub's runner otherwise.
  "$emulator" -avd "$avd" -port "$port" -no-window -gpu swiftshader_indirect -noaudio -no-boot-anim \
    -no-snapshot -wipe-data -cores 2 -memory 3072 >"$log" 2>&1 &
  local pid=$!
  for _ in $(seq 1 "$boot_seconds"); do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "::error::emulator $avd exited during boot" >&2
      tail -50 "$log" >&2
      return 1
    fi
    if [ "$("$adb" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; then
      for scale in window_animation_scale transition_animation_scale animator_duration_scale; do
        "$adb" -s "$serial" shell settings put global "$scale" 0
      done
      echo "emulator $avd booted as $serial"
      return 0
    fi
    sleep 1
  done
  echo "::error::emulator $avd did not boot in $boot_seconds s" >&2
  tail -50 "$log" >&2
  return 1
}

stop() {
  running || return 0
  "$adb" -s "$serial" emu kill >/dev/null 2>&1 || true
  for _ in $(seq 1 30); do
    running || return 0
    sleep 1
  done
  echo "::warning::emulator $serial did not stop in 30 s"
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  *)
    echo "usage: $0 start | stop" >&2
    exit 2
    ;;
esac
