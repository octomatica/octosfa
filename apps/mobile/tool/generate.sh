#!/usr/bin/env bash
# Regenerates the code made from contracts and annotations (RFC-3 gate 2):
#   - the Dart API client and models from contracts/openapi/mobile.yaml (swagger_parser);
#   - build_runner outputs: retrofit, json_serializable, drift (*.g.dart);
#   - the strings of the interface from lib/l10n/*.arb (flutter gen-l10n, l10n.yaml).
# The result is committed. CI runs this and fails on any diff (scripts/ci/mobile-codegen-check.sh).
# DART and FLUTTER select the SDK: `fvm dart`/`fvm flutter` locally (default), plain in CI.
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a dart <<<"${DART:-fvm dart}"
read -r -a flutter <<<"${FLUTTER:-fvm flutter}"

rm -rf lib/api/generated
"${dart[@]}" run swagger_parser
"${dart[@]}" run build_runner build --delete-conflicting-outputs
"${dart[@]}" format lib/api/generated lib/data/db >/dev/null
rm -rf lib/l10n/generated
"${flutter[@]}" gen-l10n
