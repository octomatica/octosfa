#!/usr/bin/env bash
# Installs pinned oasdiff (Linux x64): the OpenAPI compatibility check of the mobile API (RFC-3 gate 2).
# Into /usr/local/bin on GitHub's runner; on the owner's machine (no sudo, ADR-0037) into the job's
# temporary directory, added to PATH of the next steps. Version AND sha256 are hardcoded, as in install-scanners.sh.
# Locally: `brew install oasdiff` or a release binary from github.com/oasdiff/oasdiff.
set -euo pipefail

OASDIFF_VERSION=1.33.0
OASDIFF_SHA256=43a4e328e2d13ba1552d760aa68d2485c75c5621f309f6ff64ae895188345247 # oasdiff_..._linux_amd64.tar.gz

tmp="$(mktemp -d)"
cd "$tmp"

# oasdiff (Apache-2.0)
curl -sSfL -o oasdiff.tar.gz \
  "https://github.com/oasdiff/oasdiff/releases/download/v${OASDIFF_VERSION}/oasdiff_${OASDIFF_VERSION}_linux_amd64.tar.gz"
echo "${OASDIFF_SHA256}  oasdiff.tar.gz" | sha256sum -c -
tar -xzf oasdiff.tar.gz oasdiff
if [ "${RUNNER_ENVIRONMENT:-}" = self-hosted ]; then
  bin="${RUNNER_TEMP:?}/oasdiff-bin"
  install -D -m 0755 oasdiff "$bin/oasdiff"
  echo "$bin" >> "${GITHUB_PATH:?}"
  "$bin/oasdiff" --version
else
  sudo install -m 0755 oasdiff /usr/local/bin/oasdiff
  oasdiff --version
fi
