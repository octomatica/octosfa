#!/usr/bin/env bash
# Installs pinned gitleaks and osv-scanner (Linux x64) into /usr/local/bin.
# Versions AND sha256 are hardcoded here: the checksum files published next to the
# binaries are deliberately not trusted. Bumping a version = bump both values in a PR.
set -euo pipefail

GITLEAKS_VERSION=8.30.1
GITLEAKS_SHA256=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb # gitleaks_..._linux_x64.tar.gz
OSV_VERSION=2.7.0
OSV_SHA256=160c6253e2922e9e0a6a9771c5c4c40a4b3c6090b34a3cdd5e80c96cc2e4218b # osv-scanner_linux_amd64

tmp="$(mktemp -d)"
cd "$tmp"

# gitleaks (MIT)
curl -sSfL -o gitleaks.tar.gz \
  "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"
echo "${GITLEAKS_SHA256}  gitleaks.tar.gz" | sha256sum -c -
tar -xzf gitleaks.tar.gz gitleaks
sudo install -m 0755 gitleaks /usr/local/bin/gitleaks

# osv-scanner (Apache-2.0)
curl -sSfL -o osv-scanner \
  "https://github.com/google/osv-scanner/releases/download/v${OSV_VERSION}/osv-scanner_linux_amd64"
echo "${OSV_SHA256}  osv-scanner" | sha256sum -c -
sudo install -m 0755 osv-scanner /usr/local/bin/osv-scanner

gitleaks version
osv-scanner --version
