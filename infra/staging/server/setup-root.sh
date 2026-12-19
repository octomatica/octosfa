#!/usr/bin/env bash
# One-time preparation of the staging server (shared, ADR-0010) and of the pilot production server
# (the shared server of the legacy backend, ADR-0144 addendum 2026-12-19), run as root. Idempotent.
#   sudo bash setup-root.sh [user] [memory] [cpu]      defaults: deploy 3G 200%
#   sudo bash setup-root.sh --extras-only               only the rootless extras step (tests)
# Steps: rootless Docker extras of the installed Docker (docker-ce: the package of the same version,
# pinned; Ubuntu's docker.io: Docker's static archive of the same version), linger, resource limit of
# the user's slice, rootless Docker service of the user. Does not touch nginx, the system Docker, its
# packages or other users. Afterwards, as the user: bash check-server.sh (from infra/staging/).
set -euo pipefail

say() { printf '[setup] %s\n' "$*"; }
die() {
  printf '[setup] ERROR: %s\n' "$*" >&2
  exit 1
}

# Where the extras from Docker's static archive go: next to dockerd and docker, as the
# docker-ce-rootless-extras package puts them (dockerd-rootless-setuptool.sh runs $BIN/docker).
EXTRAS_BIN="${EXTRAS_BIN:-/usr/bin}"
# Version of the installed static extras; check-server.sh compares it with dockerd.
EXTRAS_VERSION_FILE="${EXTRAS_VERSION_FILE:-/usr/local/share/octosfa/docker-rootless-extras.version}"
EXTRAS_URL="${EXTRAS_URL:-https://download.docker.com/linux/static/stable}"

installed_version() { # package → its version if installed, else nothing (removed packages keep one)
  # Any selection (install, hold after apt-mark hold, ...): only the installed state matters.
  dpkg-query -W -f='${Status} ${Version}' "$1" 2>/dev/null | sed -n 's/^[a-z]* ok installed //p'
}

# docker.io (Ubuntu) has no rootless extras package: Docker publishes the same files as a static
# archive per version. The archive must match dockerd (as with docker-ce, ADR-0010); Docker publishes
# no checksum for it, so the trust is HTTPS of download.docker.com, as for the apt key of docker-ce.
static_extras() {
  local version arch tmp file
  version="$(dockerd --version 2>/dev/null | sed -n 's/^Docker version \([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\).*/\1/p')"
  [ -n "$version" ] || die "cannot read the version of dockerd (dockerd --version)"
  case "$(dpkg --print-architecture)" in
  amd64) arch=x86_64 ;;
  arm64) arch=aarch64 ;;
  *) die "no static rootless extras for architecture $(dpkg --print-architecture)" ;;
  esac
  if [ "$(cat "$EXTRAS_VERSION_FILE" 2>/dev/null)" = "$version" ] && [ -x "$EXTRAS_BIN/rootlesskit" ]; then
    say "docker.io: rootless extras $version are already installed in $EXTRAS_BIN"
    return 0
  fi
  say "docker.io $version: installing Docker's static rootless extras $version into $EXTRAS_BIN"
  tmp="$(mktemp -d)"
  # shellcheck disable=SC2064 # the path is fixed now
  trap "rm -rf '$tmp'" EXIT
  curl --proto '=https' --tlsv1.2 -fsSL "$EXTRAS_URL/$arch/docker-rootless-extras-$version.tgz" -o "$tmp/extras.tgz" ||
    die "cannot download docker-rootless-extras-$version.tgz for $arch from $EXTRAS_URL"
  say "sha256 of the archive: $(sha256sum "$tmp/extras.tgz" | cut -d' ' -f1)"
  tar -xzf "$tmp/extras.tgz" -C "$tmp"
  for file in rootlesskit dockerd-rootless.sh dockerd-rootless-setuptool.sh; do
    [ -f "$tmp/docker-rootless-extras/$file" ] || die "the archive has no $file"
  done
  for file in "$tmp"/docker-rootless-extras/*; do
    install -m 755 "$file" "$EXTRAS_BIN/${file##*/}"
  done
  install -d -m 755 "$(dirname "$EXTRAS_VERSION_FILE")"
  printf '%s\n' "$version" >"$EXTRAS_VERSION_FILE"
}

[ "$(id -u)" -eq 0 ] || die "run as root"

if [ "${1-}" = --extras-only ]; then
  [ -n "$(installed_version docker.io)" ] || die "--extras-only is for docker.io: it is not installed"
  static_extras
  exit 0
fi

USER_NAME="${1:-deploy}"
MEMORY="${2:-3G}"
CPU="${3:-200%}"

id "$USER_NAME" >/dev/null 2>&1 || die "user $USER_NAME does not exist (create it with a key-only login first)"
uid="$(id -u "$USER_NAME")"

for group in docker sudo admin wheel; do
  if id -nG "$USER_NAME" | tr ' ' '\n' | grep -qx "$group"; then
    die "$USER_NAME is in group $group: remove it (gpasswd -d $USER_NAME $group), it gives root on the server"
  fi
done

# Rootless extras must match the installed Docker: newer extras lack rootlesskit-docker-proxy
# that an older dockerd needs. Update Docker only together with them (ADR-0010).
if docker_version="$(installed_version docker-ce)" && [ -n "$docker_version" ]; then
  say "docker-ce $docker_version: installing uidmap, dbus-user-session, docker-ce-rootless-extras of the same version"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --allow-change-held-packages \
    uidmap dbus-user-session "docker-ce-rootless-extras=$docker_version"
  apt-mark hold docker-ce-rootless-extras >/dev/null
elif [ -n "$(installed_version docker.io)" ]; then
  # Shared server with Ubuntu's Docker (ADR-0144 addendum 2026-12-19): docker.io stays as it is and is
  # not held, the other services of the server need its updates. slirp4netns: network of rootless Docker.
  # --no-upgrade: packages of the server that are already there are not upgraded by this script.
  say "docker.io: installing uidmap, dbus-user-session, slirp4netns"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-upgrade uidmap dbus-user-session slirp4netns
  static_extras
else
  die "neither docker-ce nor docker.io is installed"
fi
docker compose version >/dev/null 2>&1 || die "the docker compose plugin is missing (docker-compose-plugin or docker-compose-v2)"

# Ubuntu 24.04 forbids unprivileged user namespaces to unconfined programs: rootlesskit needs its own
# AppArmor profile (Docker docs, rootless prerequisites). Older releases have no such switch.
if [ "$(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ]; then
  rootlesskit="$(command -v rootlesskit)" || die "rootlesskit is not installed (rootless extras)"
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
