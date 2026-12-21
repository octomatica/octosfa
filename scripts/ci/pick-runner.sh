#!/usr/bin/env bash
# Where the jobs that may run on the owner's machine go (ADR-0037). Prints `<name>=<runs-on JSON>`
# lines for $GITHUB_OUTPUT. Usage: pick-runner.sh <name>=<labels JSON|empty> ...
#   empty                        -> "ubuntu-latest"
#   labels, no GH_TOKEN          -> the labels as given (the job waits for the machine, as before)
#   labels, GH_TOKEN             -> the labels if a runner with all of them is online, else
#                                   "ubuntu-latest" with a warning: an offline machine never blocks CI
#   FOREIGN=true                 -> "ubuntu-latest" for every job: a pull request from another
#                                   repository (a fork of the public repository) never runs on the
#                                   owner's machine
# GH_TOKEN reads the repository's runners (fine-grained token, Administration: read-only). Failing to
# read them also falls back to GitHub's runner. RUNNERS_JSON (tests) replaces the API call.
set -euo pipefail

hosted='"ubuntu-latest"'
runners=""
runners_read=""

read_runners() {
  [ -n "$runners_read" ] && return
  runners_read=1
  if [ -n "${RUNNERS_JSON:-}" ]; then
    runners="$RUNNERS_JSON"
  elif ! runners="$(gh api "repos/${GITHUB_REPOSITORY:?}/actions/runners?per_page=100" 2>/dev/null)"; then
    echo "::warning::cannot read self-hosted runners (RUNNER_STATUS_TOKEN expired or lacks Administration: read), using GitHub's runner" >&2
    runners=""
  fi
}

for arg in "$@"; do
  name="${arg%%=*}"
  labels="${arg#*=}"
  if [ -n "$labels" ] && [ "${FOREIGN:-}" = true ]; then
    echo "::notice::$name: pull request from another repository, using GitHub's runner" >&2
    labels=""
  fi
  if [ -z "$labels" ]; then
    echo "$name=$hosted"
    continue
  fi
  if ! jq -e 'type == "array" and length > 0 and all(type == "string")' <<<"$labels" >/dev/null 2>&1; then
    echo "::error::$name: runner labels must be a JSON array of strings, got: $labels" >&2
    exit 1
  fi
  labels="$(jq -c . <<<"$labels")"
  if [ -z "${GH_TOKEN:-}" ] && [ -z "${RUNNERS_JSON:-}" ]; then
    echo "$name=$labels"
    continue
  fi
  read_runners
  # GitHub matches labels case-insensitively.
  if [ -n "$runners" ] && jq -e --argjson want "$labels" '
      [$want[] | ascii_downcase] as $w
      | any(.runners[]; .status == "online" and ([.labels[].name | ascii_downcase] as $have | all($w[]; IN($have[]))))
    ' <<<"$runners" >/dev/null; then
    echo "$name=$labels"
  else
    [ -n "$runners" ] && echo "::warning::$name: no online runner with labels $labels, using GitHub's runner" >&2
    echo "$name=$hosted"
  fi
done
