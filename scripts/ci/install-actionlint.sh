#!/usr/bin/env bash
# Installs pinned actionlint (Linux x64): the check of the GitHub workflows (task 7.9), CI job
# `mobile-release`. GitHub's runner only, into /usr/local/bin. Version AND sha256 are hardcoded, as in
# install-oasdiff.sh. Locally: `brew install actionlint` or a release binary from github.com/rhysd/actionlint.
set -euo pipefail

ACTIONLINT_VERSION=1.7.9
ACTIONLINT_SHA256=233b280d05e100837f4af1433c7b40a5dcb306e3aa68fb4f17f8a7f45a7df7b4 # actionlint_..._linux_amd64.tar.gz

tmp="$(mktemp -d)"
cd "$tmp"

# actionlint (MIT)
curl -sSfL -o actionlint.tar.gz \
  "https://github.com/rhysd/actionlint/releases/download/v${ACTIONLINT_VERSION}/actionlint_${ACTIONLINT_VERSION}_linux_amd64.tar.gz"
echo "${ACTIONLINT_SHA256}  actionlint.tar.gz" | sha256sum -c -
tar -xzf actionlint.tar.gz actionlint
sudo install -m 0755 actionlint /usr/local/bin/actionlint
actionlint -version
