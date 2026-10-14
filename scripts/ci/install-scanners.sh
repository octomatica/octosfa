#!/usr/bin/env bash
# Installs pinned gitleaks and osv-scanner (Linux x64) into /usr/local/bin, verifying SHA-256.
# Env: GITLEAKS_VERSION, OSV_VERSION.
set -euo pipefail
: "${GITLEAKS_VERSION:?}" "${OSV_VERSION:?}"
tmp="$(mktemp -d)"
cd "$tmp"

# gitleaks (MIT)
gl_base="https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}"
curl -sSfL -O "$gl_base/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"
curl -sSfL -O "$gl_base/gitleaks_${GITLEAKS_VERSION}_checksums.txt"
grep " gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz\$" "gitleaks_${GITLEAKS_VERSION}_checksums.txt" | sha256sum -c -
tar -xzf "gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz" gitleaks
sudo install -m 0755 gitleaks /usr/local/bin/gitleaks

# osv-scanner (Apache-2.0)
osv_base="https://github.com/google/osv-scanner/releases/download/v${OSV_VERSION}"
curl -sSfL -o osv-scanner "$osv_base/osv-scanner_linux_amd64"
curl -sSfL -o osv-sums.txt "$osv_base/osv-scanner_SHA256SUMS"
grep " osv-scanner_linux_amd64\$" osv-sums.txt | sed 's/osv-scanner_linux_amd64/osv-scanner/' | sha256sum -c -
sudo install -m 0755 osv-scanner /usr/local/bin/osv-scanner

gitleaks version
osv-scanner --version
