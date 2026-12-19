#!/usr/bin/env bash
# Test of the docker.io branch of setup-root.sh (ADR-0144 addendum 2026-12-19) in a container of
# Ubuntu 22.04 with Ubuntu's docker.io, as on the shared production server: Docker's static rootless
# extras of the dockerd version land next to dockerd, a second run keeps them, a held docker.io counts,
# a failed download stops the script, and check-server.sh warns when docker.io and the extras differ.
# The rest of setup-root.sh (linger, slice limit, the user's systemd service) needs a real systemd:
# it is checked by hand on the server (check-server.sh). Needs Docker and the network (Ubuntu archive,
# download.docker.com).
# Usage (repository root): infra/staging/server/setup-root.test.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
IMAGE="${SETUP_ROOT_TEST_IMAGE:-ubuntu:22.04}"

docker run --rm -i -v "$ROOT/infra/staging:/src:ro" "$IMAGE" bash -s <<'TEST'
set -euo pipefail
fail() { echo "FAIL: $*" >&2; exit 1; }
step() { echo "== $*"; }

step "Ubuntu's docker.io, no rootless extras"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends docker.io curl ca-certificates >/dev/null
version="$(dockerd --version | sed -n 's/^Docker version \([0-9.]*\),.*/\1/p')"
[ -n "$version" ] || fail "no dockerd version"
! command -v rootlesskit >/dev/null || fail "rootlesskit is there before the script"

step "--extras-only installs the static extras of dockerd $version next to dockerd"
out="$(bash /src/server/setup-root.sh --extras-only 2>&1)" || fail "setup-root.sh: $out"
echo "$out"
for f in rootlesskit dockerd-rootless.sh dockerd-rootless-setuptool.sh; do
  [ -x "/usr/bin/$f" ] || fail "/usr/bin/$f missing"
done
[ "$(cat /usr/local/share/octosfa/docker-rootless-extras.version)" = "$version" ] || fail "version file"
grep -q 'sha256 of the archive: [0-9a-f]\{64\}' <<<"$out" || fail "no sha256 in the output"
# dockerd-rootless-setuptool.sh takes the directory of dockerd-rootless.sh as BIN and runs $BIN/docker.
[ "$(dirname "$(command -v dockerd-rootless.sh)")" = "$(dirname "$(command -v docker)")" ] ||
  fail "dockerd-rootless.sh is not next to docker"

step "second run: already installed, nothing downloaded"
out="$(EXTRAS_URL=https://127.0.0.1:9 bash /src/server/setup-root.sh --extras-only 2>&1)" || fail "rerun: $out"
grep -q 'already installed' <<<"$out" || fail "rerun downloaded: $out"

step "a held docker.io (apt-mark hold) counts as installed"
apt-mark hold docker.io >/dev/null
out="$(EXTRAS_URL=https://127.0.0.1:9 bash /src/server/setup-root.sh --extras-only 2>&1)" || fail "held docker.io: $out"
grep -q 'already installed' <<<"$out" || fail "held docker.io: $out"
apt-mark unhold docker.io >/dev/null

step "a failed download stops the script"
echo 0.0.1 >/usr/local/share/octosfa/docker-rootless-extras.version
if out="$(EXTRAS_URL=https://127.0.0.1:9 bash /src/server/setup-root.sh --extras-only 2>&1)"; then
  fail "no failure on a failed download"
fi
grep -q "cannot download docker-rootless-extras-$version.tgz" <<<"$out" || fail "message: $out"

step "check-server.sh warns when docker.io and the extras differ"
useradd -m tester
out="$(su tester -c 'bash /src/check-server.sh' 2>&1)" || true
grep -q "warning: rootless extras 0.0.1 differ from dockerd $version" <<<"$out" || fail "no warning: $out"
echo "$version" >/usr/local/share/octosfa/docker-rootless-extras.version
out="$(su tester -c 'bash /src/check-server.sh' 2>&1)" || true
! grep -q 'warning: rootless extras' <<<"$out" || fail "warning with matching versions: $out"

step "without docker.io, --extras-only refuses"
apt-get remove -y -qq docker.io >/dev/null
if out="$(bash /src/server/setup-root.sh --extras-only 2>&1)"; then fail "no refusal without docker.io"; fi
grep -q 'docker.io: it is not installed' <<<"$out" || fail "message: $out"

echo "setup-root.test.sh: ok"
TEST
