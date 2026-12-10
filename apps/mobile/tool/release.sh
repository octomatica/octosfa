#!/usr/bin/env bash
# Release X.Y.Z of the staging app io.octomatica.sfa.staging to testers, started by the owner on his
# own machine (ADR-0095): Android to Firebase App Distribution, iOS to TestFlight (on a Mac), the tag
# mobile/vX.Y.Z and the GitHub Release with the APK, then the version in App versions of the admin.
# Run from anywhere, on main after the PR "Release X.Y.Z" is merged and pulled.
#
#   tool/release.sh                  # android, ios (on a Mac only), github and admin
#   tool/release.sh android github   # only the named steps, e.g. to repeat one that failed
#
# Version, build number and notes come from pubspec.yaml and CHANGELOG.md, checked by
# scripts/release/mobile-release.mjs before anything is built. Secrets come from the environment or
# are asked for without echo, so they stay out of shell history (ADR-0006). Variables and the
# one-time setup: apps/mobile/CLAUDE.md, «Релиз».
set -euo pipefail
cd "$(dirname "$0")/.."
root="$(git rev-parse --show-toplevel)"

fail() {
  echo "error: $*" >&2
  exit 1
}
usage='usage: tool/release.sh [android] [ios] [github] [admin]'

steps=("$@")
if [ ${#steps[@]} -eq 0 ]; then
  steps=(android)
  [ "$(uname -s)" = Darwin ] && steps+=(ios)
  steps+=(github admin)
fi
for step in "${steps[@]}"; do
  case "$step" in
    android | github | admin) ;;
    ios) [ "$(uname -s)" = Darwin ] || fail "the ios step needs a Mac (Xcode)" ;;
    *) echo "$usage" >&2 && exit 2 ;;
  esac
done
has() { [[ " ${steps[*]} " == *" $1 "* ]]; }

# Built only from what is in main: the tag then points at a commit everyone has.
[ -z "$(git status --porcelain)" ] || fail "uncommitted changes: release from a clean checkout of main"
git fetch -q --tags origin main
git merge-base --is-ancestor HEAD origin/main || fail "HEAD is not in origin/main: merge the release PR and pull main"

version="$(sed -nE 's/^version:[[:space:]]*([0-9]+\.[0-9]+\.[0-9]+)\+[0-9]+[[:space:]]*$/\1/p' pubspec.yaml)"
[ -n "$version" ] || fail "pubspec.yaml: version must be X.Y.Z+N"
tag="mobile/v$version"
checked="$(cd "$root" && node scripts/release/mobile-release.mjs check "$tag")"
build="$(sed -n 's/^build=//p' <<<"$checked")"
previous_tag="$(sed -n 's/^previous_tag=//p' <<<"$checked")"
if has github && git ls-remote --exit-code --tags origin "refs/tags/$tag" >/dev/null; then
  fail "$tag is already released; a new release starts with a new version in pubspec.yaml"
fi
echo "Release $version+$build (steps: ${steps[*]})"

mkdir -p build
(cd "$root" && node scripts/release/mobile-release.mjs notes "$version") >build/release-notes.md
export RELEASE_NOTES_FILE="$PWD/build/release-notes.md"

ask() {
  if [ -z "${!1:-}" ]; then
    read -rsp "$1: " value </dev/tty
    echo >&2
    export "$1=$value"
  fi
}
need() { [ -n "${!1:-}" ] || fail "$1 is not set (apps/mobile/CLAUDE.md, «Релиз»)"; }

if has android || has ios; then
  ask SFA_SENTRY_DSN
  ask SFA_STADIA_MAPS_API_KEY
fi
if has android; then
  need SFA_UPLOAD_KEYSTORE
  need FIREBASE_APP_DISTRIBUTION_CREDENTIALS_PATH
  export SFA_UPLOAD_KEY_ALIAS="${SFA_UPLOAD_KEY_ALIAS:-upload}"
  ask SFA_UPLOAD_KEYSTORE_PASSWORD
  # A PKCS12 keystore has one password for the store and the key.
  export SFA_UPLOAD_KEY_PASSWORD="${SFA_UPLOAD_KEY_PASSWORD:-$SFA_UPLOAD_KEYSTORE_PASSWORD}"
fi
if has ios; then
  for name in APP_STORE_CONNECT_API_KEY_ID APP_STORE_CONNECT_API_ISSUER_ID APP_STORE_CONNECT_API_KEY_PATH; do
    need "$name"
  done
fi
if has admin; then
  # A Platform admin of the admin app (staging unless SFA_ADMIN_API_URL says otherwise).
  ask SFA_ADMIN_EMAIL
  ask SFA_ADMIN_PASSWORD
fi
if has github; then
  command -v gh >/dev/null || fail "the github step needs the GitHub CLI (gh auth login)"
fi

if has android || has ios; then
  bundle check >/dev/null 2>&1 || bundle install
fi
if has android; then
  bundle exec fastlane android staging
fi
if has ios; then
  bundle exec fastlane ios staging
fi

if has github; then
  apk=build/app/outputs/flutter-apk/app-staging-release.apk
  [ -f "$apk" ] || fail "no $apk: run the android step first"
  asset="build/octosfa-staging-$version-$build.apk"
  cp "$apk" "$asset"
  git tag "$tag" HEAD
  git push origin "$tag"
  # Body: the CHANGELOG section (for people, English), then GitHub's notes from the titles of the
  # PRs since the previous mobile tag (for us), ADR-0069 p. 7.
  args=(--title "Mobile $version ($build)" --notes-file "$RELEASE_NOTES_FILE" --generate-notes --verify-tag)
  [ -n "$previous_tag" ] && args+=(--notes-start-tag "$previous_tag")
  gh release create "$tag" "$asset" "${args[@]}"
fi
if has admin; then
  # Status released, both platforms, notes from CHANGELOG.md; a version already there is left as it is.
  (cd "$root" && node scripts/release/mobile-release.mjs publish)
fi
echo "Done: $version+$build"
