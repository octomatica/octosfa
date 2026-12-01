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
# SFA_SENTRY_DSN and SFA_STADIA_MAPS_API_KEY come from the environment, never from the repository
# (ADR-0006, ADR-0048); without the DSN the build reports no errors, without the key the day map has
# no tiles (grey background, markers and route still shown). Names of OctoSFA's dart-defines carry
# the SFA_ prefix (ADR-0145 p. 6).
set -euo pipefail
cd "$(dirname "$0")/.."
flutter_cmd=${FLUTTER:-fvm flutter}
# Some setups export FLUTTER as the SDK directory, not a command: fall back to fvm then.
[ -d "$flutter_cmd" ] && flutter_cmd='fvm flutter'
read -r -a flutter <<<"$flutter_cmd"

usage='usage: tool/staging.sh <build <target>|run> [flutter options]'
[ $# -ge 1 ] || { echo "$usage" >&2; exit 2; }
command=("$1")
shift
if [ "${command[0]}" = build ]; then
  [ $# -ge 1 ] || { echo "$usage" >&2; exit 2; }
  command+=("$1")
  shift
fi

args=(--flavor staging --dart-define-from-file=config/staging.json)
if [ -n "${SFA_SENTRY_DSN:-}" ]; then
  args+=("--dart-define=SFA_SENTRY_DSN=$SFA_SENTRY_DSN")
else
  echo "warning: SFA_SENTRY_DSN is not set: errors of this build do not reach Sentry" >&2
fi
if [ -n "${SFA_STADIA_MAPS_API_KEY:-}" ]; then
  args+=("--dart-define=SFA_STADIA_MAPS_API_KEY=$SFA_STADIA_MAPS_API_KEY")
else
  echo "warning: SFA_STADIA_MAPS_API_KEY is not set: the day map of this build shows no tiles" >&2
fi
exec "${flutter[@]}" "${command[@]}" "${args[@]}" "$@"
