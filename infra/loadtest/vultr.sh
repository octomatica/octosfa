#!/usr/bin/env bash
# Temporary server of the load test in Vultr (task 7.14, ADR-0093) through the Vultr API v2.
#   VULTR_API_KEY=… vultr.sh create <label> <ssh-public-key-file>   # prints: <instance id> <ip>
#   VULTR_API_KEY=… vultr.sh delete <label>                         # every instance and key of it
# `create` takes the cheapest plan in Frankfurt with PLAN_VCPU vCPU, PLAN_RAM_MB of memory and at
# least PLAN_DISK_GB of disk (default 8 / 32768 / 160) unless PLAN names one, and Ubuntu 24.04.
# Hourly billing: the server costs only while it exists; `delete` is safe to repeat.
set -euo pipefail

API=https://api.vultr.com/v2
REGION=${REGION:-fra}
: "${VULTR_API_KEY:?is not set}"

vultr() {
  local method=$1 path=$2
  shift 2
  curl -sS --fail-with-body -X "$method" -H "Authorization: Bearer $VULTR_API_KEY" \
    -H "Content-Type: application/json" "$API$path" "$@"
}

create() {
  local label=$1 pubkey=$2
  local plan=${PLAN:-}
  if [ -z "$plan" ]; then
    plan=$(vultr GET "/plans?per_page=500" | jq -r --arg r "$REGION" \
      --argjson cpu "${PLAN_VCPU:-8}" --argjson ram "${PLAN_RAM_MB:-32768}" \
      --argjson disk "${PLAN_DISK_GB:-160}" '
        [.plans[] | select(.vcpu_count == $cpu and .ram == $ram and .disk >= $disk
                           and (.locations | index($r)))]
        | sort_by(.monthly_cost) | first | .id // empty')
    [ -n "$plan" ] || { echo "no plan with ${PLAN_VCPU:-8} vCPU / ${PLAN_RAM_MB:-32768} MB in $REGION" >&2; exit 1; }
  fi
  local os
  os=$(vultr GET "/os?per_page=500" | jq -r '[.os[] | select(.name == "Ubuntu 24.04 LTS x64")][0].id')
  local key
  key=$(vultr POST /ssh-keys -d "$(jq -n --arg n "$label" --arg k "$(cat "$pubkey")" '{name: $n, ssh_key: $k}')" |
    jq -r .ssh_key.id)
  local id
  id=$(vultr POST /instances -d "$(jq -n --arg r "$REGION" --arg p "$plan" --argjson os "$os" \
    --arg l "$label" --arg k "$key" \
    '{region: $r, plan: $p, os_id: $os, label: $l, hostname: $l, sshkey_id: [$k], backups: "disabled"}')" |
    jq -r .instance.id)
  echo "plan $plan, instance $id" >&2
  local ip=""
  for _ in $(seq 1 90); do
    local state
    state=$(vultr GET "/instances/$id")
    if [ "$(jq -r .instance.status <<<"$state")" = active ] &&
      [ "$(jq -r .instance.power_status <<<"$state")" = running ] &&
      [ "$(jq -r .instance.main_ip <<<"$state")" != 0.0.0.0 ]; then
      ip=$(jq -r .instance.main_ip <<<"$state")
      break
    fi
    sleep 10
  done
  [ -n "$ip" ] || { echo "instance $id did not start in 15 minutes" >&2; exit 1; }
  echo "$id $ip"
}

delete() {
  local label=$1
  for id in $(vultr GET "/instances?label=$label&per_page=500" | jq -r '.instances[].id'); do
    vultr DELETE "/instances/$id" >/dev/null
    echo "deleted instance $id" >&2
  done
  for id in $(vultr GET "/ssh-keys?per_page=500" | jq -r --arg n "$label" '.ssh_keys[] | select(.name == $n) | .id'); do
    vultr DELETE "/ssh-keys/$id" >/dev/null
    echo "deleted ssh key $id" >&2
  done
}

case "${1:-}" in
  create) create "$2" "$3" ;;
  delete) delete "$2" ;;
  *) echo "usage: vultr.sh create <label> <pubkey-file> | delete <label>" >&2; exit 2 ;;
esac
