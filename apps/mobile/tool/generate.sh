#!/usr/bin/env bash
# Regenerates the code made from contracts and annotations (RFC-3 gate 2):
#   - the Dart API client and models from contracts/openapi/mobile.yaml (swagger_parser);
#   - build_runner outputs: retrofit, json_serializable, drift (*.g.dart).
# The result is committed. CI runs this and fails on any diff (scripts/ci/mobile-codegen-check.sh).
# DART selects the SDK: `fvm dart` locally (default), plain `dart` in CI.
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -a dart <<<"${DART:-fvm dart}"

rm -rf lib/api/generated
"${dart[@]}" run swagger_parser
"${dart[@]}" run build_runner build --delete-conflicting-outputs
"${dart[@]}" format lib/api/generated lib/data/db >/dev/null
