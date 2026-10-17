#!/usr/bin/env bash
# Runs a Flutter command for the staging test app `io.octomatica.sfa.staging` (ADR-0013): flavor
# `staging` plus config/staging.json (API api.staging.sfa.octomatica.io, Sentry environment
# `staging`). Run from anywhere; FLUTTER selects the SDK (`fvm flutter` locally, `flutter` in CI).
#
#   tool/staging.sh build apk                  # APK to install over USB
#   tool/staging.sh build appbundle            # AAB
#   tool/staging.sh run --release -d <device>  # build, install and start on a connected phone
#   tool/staging.sh build ipa                  # iOS archive (on a Mac, signed by Xcode)
#
# SENTRY_DSN comes from the environment, never from the repository (ADR-0006); without it the
# build reports no errors.
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a flutter <<<"${FLUTTER:-fvm flutter}"

usage='usage: tool/staging.sh <build <target>|run|install> [flutter options]'
[ $# -ge 1 ] || { echo "$usage" >&2; exit 2; }
command=("$1")
shift
if [ "${command[0]}" = build ]; then
  [ $# -ge 1 ] || { echo "$usage" >&2; exit 2; }
  command+=("$1")
  shift
fi

args=(--flavor staging --dart-define-from-file=config/staging.json)
if [ -n "${SENTRY_DSN:-}" ]; then
  args+=("--dart-define=SENTRY_DSN=$SENTRY_DSN")
else
  echo "warning: SENTRY_DSN is not set: errors of this build do not reach Sentry" >&2
fi
exec "${flutter[@]}" "${command[@]}" "${args[@]}" "$@"
