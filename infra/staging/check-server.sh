#!/usr/bin/env bash
# Readiness of the staging server, run as `deploy` (ADR-0010) before every deploy and by hand after
# server/setup-root.sh. Checks: rootless Docker of this user, no root paths (docker/sudo groups),
# linger, the resource limit of user-<uid>.slice is set and applied. Prints only facts, no secrets.
set -euo pipefail

problems=()
uid="$(id -u)"
[ "$uid" -ne 0 ] || problems+=("runs as root; must run as the deploy user")

for group in docker sudo admin wheel; do
  if id -nG | tr ' ' '\n' | grep -qx "$group"; then
    problems+=("$(id -un) is in group $group: this gives root on the shared server")
  fi
done

if [ -z "${DOCKER_HOST-}" ] && [ -S "/run/user/$uid/docker.sock" ]; then
  export DOCKER_HOST="unix:///run/user/$uid/docker.sock"
fi
if ! security="$(docker info --format '{{json .SecurityOptions}}' 2>/dev/null)"; then
  problems+=("Docker does not answer (rootless Docker of $(id -un): systemctl --user status docker)")
elif [[ "$security" != *rootless* ]]; then
  problems+=("Docker at ${DOCKER_HOST:-default socket} is not rootless")
fi
docker compose version >/dev/null 2>&1 || problems+=("docker compose plugin is missing")

[ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null)" = yes ] ||
  problems+=("linger is off: containers stop when the last SSH session ends (setup-root.sh)")

# Limit of the whole user (cgroup v1 cannot limit rootless containers one by one).
slice="user-$uid.slice"
memory="$(systemctl show "$slice" -p MemoryLimit --value 2>/dev/null || true)"
[ -n "$memory" ] && [ "$memory" != infinity ] ||
  memory="$(systemctl show "$slice" -p MemoryMax --value 2>/dev/null || true)"
cpu="$(systemctl show "$slice" -p CPUQuotaPerSecUSec --value 2>/dev/null || true)"
if [ -z "$memory" ] || [ "$memory" = infinity ]; then
  problems+=("no memory limit on $slice (setup-root.sh)")
fi
if [ -z "$cpu" ] || [ "$cpu" = infinity ]; then
  problems+=("no CPU quota on $slice (setup-root.sh)")
fi
# Applied, not only configured: the kernel's value for the slice (cgroup v1 or v2).
applied=""
for file in "/sys/fs/cgroup/memory/user.slice/$slice/memory.limit_in_bytes" \
  "/sys/fs/cgroup/user.slice/$slice/memory.max"; do
  if [ -r "$file" ]; then
    applied="$(cat "$file")"
    break
  fi
done
if [ -n "$memory" ] && [ "$memory" != infinity ] && [ -n "$applied" ] && [ "$applied" != "$memory" ]; then
  problems+=("memory limit of $slice is configured ($memory) but the kernel has $applied")
fi

if [ "${#problems[@]}" -gt 0 ]; then
  printf '[check-server] %s\n' "${problems[@]}" >&2
  exit 1
fi
echo "[check-server] ok: rootless Docker, linger, $slice memory limit $memory bytes, CPU $cpu per second"
