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

# Ubuntu's docker.io with Docker's static rootless extras (setup-root.sh): an update of docker.io does
# not update them. A warning, not a failure: the running daemon still has the pair it started with;
# the next restart of it (reboot) gets the new dockerd with the old extras.
extras_file="${EXTRAS_VERSION_FILE:-/usr/local/share/octosfa/docker-rootless-extras.version}"
if [ -r "$extras_file" ]; then
  extras="$(cat "$extras_file")"
  dockerd_version="$(dockerd --version 2>/dev/null | sed -n 's/^Docker version \([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\).*/\1/p')"
  if [ "$extras" != "$dockerd_version" ]; then
    printf '[check-server] warning: rootless extras %s differ from dockerd %s (docker.io was updated): as root, bash /root/setup-root.sh %s <memory> <cpu> again\n' \
      "$extras" "${dockerd_version:-unknown}" "$(id -un)" >&2
  fi
fi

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
# Applied, not only configured: the kernel's values for the slice (cgroup v1 or v2).
read_first() {
  local file
  for file in "$@"; do
    if [ -r "$file" ]; then
      cat "$file"
      return 0
    fi
  done
  return 1
}
if [ -n "$memory" ] && [ "$memory" != infinity ]; then
  if ! applied="$(read_first "/sys/fs/cgroup/memory/user.slice/$slice/memory.limit_in_bytes" \
    "/sys/fs/cgroup/user.slice/$slice/memory.max")"; then
    problems+=("cannot read the applied memory limit of $slice")
  elif [ "$applied" != "$memory" ]; then
    problems+=("memory limit of $slice is configured ($memory) but the kernel has $applied")
  fi
fi
if [ -n "$cpu" ] && [ "$cpu" != infinity ]; then
  if ! quota="$(read_first "/sys/fs/cgroup/cpu,cpuacct/user.slice/$slice/cpu.cfs_quota_us" \
    "/sys/fs/cgroup/cpu/user.slice/$slice/cpu.cfs_quota_us" "/sys/fs/cgroup/user.slice/$slice/cpu.max")"; then
    problems+=("cannot read the applied CPU quota of $slice")
  elif [ "$quota" = -1 ] || [[ "$quota" == max* ]]; then
    problems+=("CPU quota of $slice is configured ($cpu) but the kernel has none")
  fi
fi

if [ "${#problems[@]}" -gt 0 ]; then
  printf '[check-server] %s\n' "${problems[@]}" >&2
  exit 1
fi
echo "[check-server] ok: rootless Docker, linger, $slice memory limit $memory bytes, CPU $cpu per second"
