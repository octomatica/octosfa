#!/usr/bin/env bash
# Base commit the path filters, turbo --affected, coverage and OpenAPI checks compare HEAD with.
# Usage: resolve-base.sh <pull_request.base.sha|empty> <push before|empty>
# A pull_request run checks out GitHub's test merge commit (PR head merged into the current base
# branch). Its first parent is the base it was merged into. pull_request.base.sha from the event can
# be older: when main moved after the event, comparing with it counts other PRs' changes as this
# one's (docs-only PR #56 ran the emulator because of mobile PR #55 merged a minute earlier).
# Relies on the default checkout (github.sha = the merge commit); with `ref: head.sha` HEAD^1 is not the base.
set -euo pipefail
pr_base="${1:-}"
push_before="${2:-}"
if [ -n "$pr_base" ] && git rev-parse -q --verify 'HEAD^2' >/dev/null; then
  git rev-parse 'HEAD^1'
  exit 0
fi
base="${pr_base:-$push_before}"
# New branch / forced push: before is all zeros or unknown -> compare with parent.
if [ -z "$base" ] || [ "$base" = "0000000000000000000000000000000000000000" ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  base="$(git rev-parse HEAD~1 2>/dev/null || git rev-parse HEAD)"
fi
echo "$base"
