#!/usr/bin/env bash
# Lifecycle rule of the photo bucket for exports (task 5.9, ADR-0076 п. 9): files under `exports/`
# are hidden 7 days after upload and deleted a day later. Native B2 API (b2_update_bucket), not the
# S3 one: the S3 PutBucketLifecycleConfiguration of B2 refuses overlapping prefixes and would
# replace the bucket's «Keep only the last version» rule.
#
# Run by the owner, by hand, with a key that may change bucket settings (writeBuckets); the photo
# key of the API cannot and must not. Without --apply it only prints what it would change.
#
#   B2_ADMIN_KEY_ID=… B2_ADMIN_APPLICATION_KEY=… infra/staging/b2-lifecycle.sh <bucket> [--apply]
#
# Idempotent: the other rules of the bucket are kept, an `exports/` rule is replaced by this one,
# and a bucket that already has it is left alone. The change is guarded by the bucket revision
# (ifRevisionMatches): a concurrent change of the bucket fails it instead of being overwritten.
# The keys go to curl on stdin (not on its command line) and are never printed.
set -euo pipefail

api="${B2_API_URL:-https://api.backblazeb2.com}"
rule='{"fileNamePrefix":"exports/","daysFromUploadingToHiding":7,"daysFromHidingToDeleting":1}'

usage() {
  echo "usage: B2_ADMIN_KEY_ID=… B2_ADMIN_APPLICATION_KEY=… $0 <bucket> [--apply]" >&2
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

for name in B2_ADMIN_KEY_ID B2_ADMIN_APPLICATION_KEY; do
  if [ -z "${!name-}" ]; then
    echo "$name is not set" >&2
    exit 1
  fi
done
for tool in curl jq; do
  command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 1; }
done

# One call of the B2 API: curl reads its credentials (a config line) from stdin. Prints the body;
# on an error prints the call, the HTTP status and B2's code and message (they hold no secrets).
b2() {
  local call=$1 url=$2 response status
  shift 2
  if ! response=$(curl -q -sS -K - -w '\n%{http_code}' "$@" "$url"); then
    echo "$call: no network" >&2
    exit 1
  fi
  status=${response##*$'\n'}
  response=${response%$'\n'*}
  if [ "$status" != 200 ]; then
    echo "$call: HTTP $status $(jq -r '[.code, .message] | map(select(. != null)) | join(": ")' <<<"$response" 2>/dev/null || true)" >&2
    exit 1
  fi
  printf '%s' "$response"
}

auth=$(printf 'user = "%s:%s"\n' "$B2_ADMIN_KEY_ID" "$B2_ADMIN_APPLICATION_KEY" |
  b2 b2_authorize_account "$api/b2api/v3/b2_authorize_account")
account=$(jq -r '.accountId' <<<"$auth")
token=$(jq -r '.authorizationToken' <<<"$auth")
api_url=$(jq -r '.apiInfo.storageApi.apiUrl' <<<"$auth")

post() {
  local call=$1 body=$2
  printf 'header = "Authorization: %s"\n' "$token" |
    b2 "$call" "$api_url/b2api/v3/$call" -H 'Content-Type: application/json' --data-binary "$body"
}

listed=$(post b2_list_buckets "$(jq -nc --arg a "$account" --arg b "$bucket" '{accountId: $a, bucketName: $b}')")
found=$(jq -c '.buckets[0] // empty' <<<"$listed")
if [ -z "$found" ]; then
  echo "no such bucket: $bucket (or the key is not allowed to see it)" >&2
  exit 1
fi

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

body=$(jq -nc --arg a "$account" --arg id "$(jq -r '.bucketId' <<<"$found")" \
  --argjson rules "$wanted" --argjson rev "$(jq '.revision' <<<"$found")" \
  '{accountId: $a, bucketId: $id, lifecycleRules: $rules, ifRevisionMatches: $rev}')
updated=$(post b2_update_bucket "$body")
echo "updated, rules now: $(jq -c ".lifecycleRules // [] | $clean" <<<"$updated")"
