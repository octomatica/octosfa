#!/usr/bin/env bash
# Lifecycle rule of the photo bucket for exports (task 5.9, ADR-0076 п. 9): files under `exports/`
# are hidden 7 days after upload and deleted a day later. Native B2 rules through the official
# `b2` CLI (v4+, https://www.backblaze.com/docs/cloud-storage-command-line-interface), not the S3
# API: the S3 PutBucketLifecycleConfiguration of B2 refuses overlapping prefixes and would replace
# the bucket's «Keep only the last version» rule.
#
# Run by the owner, by hand, with a key that may change bucket settings (writeBuckets); the photo
# key of the API cannot and must not. The CLI takes the key from `b2 account authorize` or from
# B2_APPLICATION_KEY_ID / B2_APPLICATION_KEY; this script never sees it. Without --apply it only
# prints what it would change.
#
#   infra/staging/b2-lifecycle.sh <bucket> [--apply]
#
# Idempotent: the other rules of the bucket are kept, an `exports/` rule is replaced by this one,
# and a bucket that already has it is left alone. The CLI has no ifRevisionMatches, so the bucket
# revision is read again right before the update: a change made in between stops the script
# instead of being overwritten.
set -euo pipefail

rule='{"fileNamePrefix":"exports/","daysFromUploadingToHiding":7,"daysFromHidingToDeleting":1}'

usage() {
  echo "usage: $0 <bucket> [--apply]" >&2
  exit 2
}

bucket=""
apply=false
for arg in "$@"; do
  case "$arg" in
    --apply) apply=true ;;
    -*) usage ;;
    *) [ -z "$bucket" ] || usage; bucket="$arg" ;;
  esac
done
[ -n "$bucket" ] || usage

for tool in b2 jq; do
  command -v "$tool" >/dev/null || {
    echo "$tool is required (b2: pip install b2, brew install b2-tools)" >&2
    exit 1
  }
done

# The bucket as JSON; the CLI's own error (bad key, no such bucket, no access) goes to stderr.
get_bucket() {
  if ! b2 bucket get "$bucket"; then
    echo "b2 bucket get $bucket failed: check the key (b2 account authorize) and the bucket name" >&2
    exit 1
  fi
}

found=$(get_bucket)

# Rules without null fields, so that B2's own form of a rule compares equal to ours.
clean='map(with_entries(select(.value != null)))'
current=$(jq -c ".lifecycleRules // [] | $clean" <<<"$found")
wanted=$(jq -c --argjson rule "$rule" 'map(select(.fileNamePrefix != $rule.fileNamePrefix)) + [$rule]' <<<"$current")

echo "bucket $bucket"
echo "current rules: $current"
if jq -e --argjson w "$wanted" 'sort == ($w | sort)' <<<"$current" >/dev/null; then
  echo "the exports/ rule is already set: nothing to change"
  exit 0
fi
echo "new rules:     $wanted"
if [ "$apply" != true ]; then
  echo "dry run: nothing changed; run again with --apply to change the bucket"
  exit 0
fi

again=$(get_bucket)
if [ "$(jq '.revision' <<<"$again")" != "$(jq '.revision' <<<"$found")" ]; then
  echo "the bucket changed while the script ran: run it again" >&2
  exit 1
fi

# All rules at once (B2 replaces the whole list), one --lifecycle-rule per rule; the bucket type
# and other settings are not passed and stay as they are.
args=()
while IFS= read -r r; do
  args+=(--lifecycle-rule "$r")
done < <(jq -c '.[]' <<<"$wanted")
if ! updated=$(b2 bucket update "${args[@]}" "$bucket"); then
  echo "b2 bucket update $bucket failed" >&2
  exit 1
fi
echo "updated, rules now: $(jq -c ".lifecycleRules // [] | $clean" <<<"$updated")"
