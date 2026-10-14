#!/usr/bin/env bash
# Gate 7: secret scan over the commits introduced by a PR / push. Usage: scan-secrets.sh <base-sha|empty>
# Without a usable base (new branch) the last commit only is scanned.
set -euo pipefail
base="${1:-}"
if [ -z "$base" ] || [ "$base" = "0000000000000000000000000000000000000000" ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  range="HEAD~1..HEAD"
else
  range="$base..HEAD"
fi
echo "gitleaks range: $range"
gitleaks git --log-opts="$range" --redact --verbose --no-banner .
