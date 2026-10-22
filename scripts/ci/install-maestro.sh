#!/usr/bin/env bash
# Installs pinned Maestro CLI (ADR-0071): the UI flows of apps/mobile/maestro in the CI job mobile-flows.
# Version AND sha256 are hardcoded, as in install-oasdiff.sh. The archive is ~300 MB, so the owner's
# machine (ADR-0037) keeps the unpacked CLI in its cache directory between runs and checks the
# checksum only when it downloads; GitHub's runner downloads it every run. Adds its bin/ to PATH of
# the next steps. Needs Java 17+. Locally: https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli.
set -euo pipefail

MAESTRO_VERSION=2.8.0
MAESTRO_SHA256=b3e561161904fb391875ca5834d5b22cf0b01c052dd1b408ad83e30d8f8951b3 # maestro.zip

if [ "${RUNNER_ENVIRONMENT:-}" = self-hosted ]; then
  home="${XDG_CACHE_HOME:-$HOME/.cache}/octosfa/maestro-$MAESTRO_VERSION"
else
  home="${RUNNER_TEMP:?}/maestro-$MAESTRO_VERSION"
fi

if [ ! -x "$home/bin/maestro" ]; then
  tmp="$(mktemp -d)"
  # Maestro CLI (Apache-2.0)
  curl -sSfL -o "$tmp/maestro.zip" \
    "https://github.com/mobile-dev-inc/maestro/releases/download/cli-${MAESTRO_VERSION}/maestro.zip"
  echo "${MAESTRO_SHA256}  $tmp/maestro.zip" | sha256sum -c -
  unzip -q "$tmp/maestro.zip" -d "$tmp"
  rm -rf "$home"
  mkdir -p "$(dirname "$home")"
  mv "$tmp/maestro" "$home"
  rm -rf "$tmp"
fi

echo "$home/bin" >> "${GITHUB_PATH:?}"
MAESTRO_CLI_NO_ANALYTICS=1 "$home/bin/maestro" --version
