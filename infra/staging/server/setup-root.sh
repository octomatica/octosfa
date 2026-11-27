#!/usr/bin/env bash
# One-time preparation of the staging server (shared, ADR-0010) and of the pilot production server
# (its own, ADR-0144), run as root. Idempotent.
#   sudo bash setup-root.sh [user] [memory] [cpu]      defaults: deploy 3G 200%
# Steps: rootless Docker packages (extras pinned to the installed docker-ce), linger, resource limit
# of the user's slice, rootless Docker service of the user. Does not touch nginx, the system Docker
# or other users. Afterwards, as the user: bash check-server.sh (from infra/staging/).
set -euo pipefail

USER_NAME="${1:-deploy}"
MEMORY="${2:-3G}"
CPU="${3:-200%}"

say() { printf '[setup] %s\n' "$*"; }
die() {
  printf '[setup] ERROR: %s\n' "$*" >&2
  exit 1
}

[ "$(id -u)" -eq 0 ] || die "run as root"
id "$USER_NAME" >/dev/null 2>&1 || die "user $USER_NAME does not exist (create it with a key-only login first)"
uid="$(id -u "$USER_NAME")"

for group in docker sudo admin wheel; do
  if id -nG "$USER_NAME" | tr ' ' '\n' | grep -qx "$group"; then
    die "$USER_NAME is in group $group: remove it (gpasswd -d $USER_NAME $group), it gives root on the server"
  fi
done

# Rootless extras must match the installed docker-ce: newer extras lack rootlesskit-docker-proxy
# that the older dockerd needs. Update docker-ce only together with them (ADR-0010).
docker_version="$(dpkg-query -W -f='${Version}' docker-ce 2>/dev/null)" || die "docker-ce is not installed"
say "docker-ce $docker_version: installing uidmap, dbus-user-session, docker-ce-rootless-extras of the same version"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --allow-change-held-packages \
  uidmap dbus-user-session "docker-ce-rootless-extras=$docker_version"
apt-mark hold docker-ce-rootless-extras >/dev/null

# Ubuntu 24.04 forbids unprivileged user namespaces to unconfined programs: rootlesskit needs its own
# AppArmor profile (Docker docs, rootless prerequisites). Older releases have no such switch.
if [ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ]; then
  rootlesskit="$(command -v rootlesskit)" || die "rootlesskit is not installed (docker-ce-rootless-extras)"
  profile="/etc/apparmor.d/$(printf '%s' "${rootlesskit#/}" | tr / .)"
  if [ ! -f "$profile" ]; then
    say "AppArmor profile $profile: user namespaces for rootless Docker"
    printf '%s\n' 'abi <abi/4.0>,' 'include <tunables/global>' '' "$rootlesskit flags=(unconfined) {" \
      '  userns,' '' "  include if exists <local/${profile##*/}>" '}' >"$profile"
    systemctl restart apparmor.service
  fi
fi

say "linger for $USER_NAME: its containers keep running without an SSH session"
loginctl enable-linger "$USER_NAME"

# cgroup v1 (Ubuntu 20.04) cannot limit rootless containers one by one: limit the whole user.
if [ "$(stat -fc %T /sys/fs/cgroup)" = cgroup2fs ]; then memory_property=MemoryMax; else memory_property=MemoryLimit; fi
say "limit of user-$uid.slice: $memory_property=$MEMORY CPUQuota=$CPU"
systemctl set-property "user-$uid.slice" "$memory_property=$MEMORY" "CPUQuota=$CPU"

# The user's systemd manager is up after enable-linger.
for _ in $(seq 1 10); do [ -S "/run/user/$uid/bus" ] && break; sleep 1; done
as_user() { su - "$USER_NAME" -s /bin/bash -c "export XDG_RUNTIME_DIR=/run/user/$uid; $1"; }
if as_user "systemctl --user is-active --quiet docker"; then
  say "rootless Docker of $USER_NAME is already running"
else
  say "installing the rootless Docker service of $USER_NAME"
  as_user "dockerd-rootless-setuptool.sh install"
  as_user "systemctl --user enable --now docker"
fi

say "done. Next: nginx config (infra/staging/README.md or infra/production/README.md), then as $USER_NAME: bash check-server.sh"
