#!/usr/bin/env bash
# Builds the staging test app `io.octomatica.sfa.staging` and uploads it to TestFlight for internal
# testers (ADR-0029): `bundle exec fastlane ios staging` from apps/mobile. Owner's Mac only, not CI
# (ADR-0013). Run from anywhere.
#
# Version and build number come only from `version: X.Y.Z+N` in pubspec.yaml: bump N before each
# upload, the lane stops before building if TestFlight already has it.
#
# APP_STORE_CONNECT_API_KEY_ID, APP_STORE_CONNECT_API_ISSUER_ID and APP_STORE_CONNECT_API_KEY_PATH
# come from the environment (fastlane/Fastfile). SFA_SENTRY_DSN and SFA_STADIA_MAPS_API_KEY are
# asked for without echo when not set, so they stay out of shell history (ADR-0006).
set -euo pipefail
cd "$(dirname "$0")/.."

for name in APP_STORE_CONNECT_API_KEY_ID APP_STORE_CONNECT_API_ISSUER_ID APP_STORE_CONNECT_API_KEY_PATH; do
  [ -n "${!name:-}" ] || { echo "error: $name is not set (apps/mobile/CLAUDE.md, «Тестовая сборка staging»)" >&2; exit 1; }
done
for name in SFA_SENTRY_DSN SFA_STADIA_MAPS_API_KEY; do
  if [ -z "${!name:-}" ]; then
    read -rsp "$name: " value </dev/tty
    echo >&2
    export "$name=$value"
  fi
done

bundle check >/dev/null 2>&1 || bundle install
exec bundle exec fastlane ios staging "$@"
