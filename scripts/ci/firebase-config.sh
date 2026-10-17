#!/usr/bin/env bash
# Task 0.12: writes the Firebase app config of apps/mobile from GitHub Secrets. The files are
# gitignored; the Google Services Gradle plugin fails the Android build without google-services.json
# and the iOS Runner bundles GoogleService-Info.plist. Each secret holds the file base64-encoded.
# Usage: firebase-config.sh <platform>...   platforms: android, ios, dart
# Run from the repository root. Contents never reach the log.
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: $0 android|ios|dart..." >&2
  exit 2
fi

for platform in "$@"; do
  case "$platform" in
    android) var=FIREBASE_GOOGLE_SERVICES_JSON target=apps/mobile/android/app/google-services.json ;;
    ios) var=FIREBASE_GOOGLE_SERVICE_INFO_PLIST target=apps/mobile/ios/Runner/GoogleService-Info.plist ;;
    dart) var=FIREBASE_OPTIONS_DART target=apps/mobile/lib/firebase_options.dart ;;
    *)
      echo "unknown platform: $platform" >&2
      exit 2
      ;;
  esac
  if [ -z "${!var:-}" ]; then
    echo "::error::secret $var is not set: add the base64 of $target to GitHub Secrets"
    exit 1
  fi
  if ! printf '%s' "${!var}" | base64 --decode >"$target" 2>/dev/null || [ ! -s "$target" ]; then
    rm -f "$target"
    echo "::error::secret $var is not valid base64 of $target"
    exit 1
  fi
  if [ "$platform" = android ] && ! jq -e .client "$target" >/dev/null 2>&1; then
    rm -f "$target"
    echo "::error::secret $var does not decode to a google-services.json"
    exit 1
  fi
  echo "wrote $target"
done
