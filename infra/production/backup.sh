#!/usr/bin/env bash
# Database backups of the pilot production (ADR-0144), run as `deploy` on the server.
#
#   backup.sh run [--before-deploy]  pg_dump (custom format) of database `sfa` from the postgres
#                                 container of the project, encrypted with age to the public key of
#                                 the env file, PUT into the backup bucket with its write-only key and
#                                 Content-MD5 (the bucket has Object Lock); a check-in of the Sentry
#                                 cron monitor `db-backup`. --before-deploy: the first deploy (no
#                                 release in <deploy dir>/current yet) has nothing to back up and
#                                 succeeds; on any other a stopped Postgres is an error.
#   backup.sh install             copies this script to <deploy dir>/bin/ and enables the daily
#                                 systemd timer of this user (01:30 UTC) that runs it
#
# Settings come from the env file of the deploy (<deploy dir>/.env, mode 600, make-env.sh with
# DEPLOY_ENV=production): BACKUP_S3_ENDPOINT, BACKUP_REGION, BACKUP_BUCKET, BACKUP_FORCE_PATH_STYLE,
# BACKUP_KEY_ID, BACKUP_APPLICATION_KEY, BACKUP_AGE_RECIPIENT, SENTRY_DSN_API, SENTRY_ENVIRONMENT.
# The file is read line by line, never sourced. Keys reach curl in a config file on a pipe, not on
# the command line. Prints the object name, its size and the outcome only. Needs age, curl 7.75+,
# openssl (Content-MD5) and jq (the check-in).
# Restore: docs/runbooks/db-restore.md (the private age key stays with the owner, not on the server).
set -euo pipefail

# The deploy directory: where the deploy uploaded this script (<dir>/releases/<release>/ or <dir>/bin/).
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "$(basename "$(dirname "$script_dir")")" = releases ]; then
  default_dir="$(dirname "$(dirname "$script_dir")")"
elif [ "$(basename "$script_dir")" = bin ]; then
  default_dir="$(dirname "$script_dir")"
else
  default_dir="$HOME/octosfa-production"
fi
DEPLOY_DIR="${DEPLOY_DIR:-$default_dir}"
PROJECT="${COMPOSE_PROJECT:-$(basename "$DEPLOY_DIR")}"
ENV_FILE="$DEPLOY_DIR/.env"
# Objects go under this prefix of the bucket; the lifecycle rule of the bucket deletes them.
PREFIX="${BACKUP_PREFIX:-db}"
# The Sentry cron monitor: its schedule matches the timer below.
MONITOR="${BACKUP_MONITOR:-db-backup}"
SCHEDULE_HOUR=1
SCHEDULE_MINUTE=30

uid="$(id -u)"
if [ -z "${DOCKER_HOST-}" ] && [ -S "/run/user/$uid/docker.sock" ]; then
  export DOCKER_HOST="unix:///run/user/$uid/docker.sock"
fi

log() { printf '[backup] %s\n' "$*"; }
die() {
  printf '[backup] ERROR: %s\n' "$*" >&2
  exit 1
}

# A value of the env file (NAME='value', make-env.sh), without loading the file into the shell.
setting() { sed -n "s/^$1='\\(.*\\)'\$/\\1/p" "$ENV_FILE" | tail -n 1; }

check_env_file() {
  [ -f "$ENV_FILE" ] || die "$ENV_FILE does not exist"
  [ "$(stat -c '%a' "$ENV_FILE")" = 600 ] || die "$ENV_FILE must have mode 600"
  [ "$(stat -c '%u' "$ENV_FILE")" = "$uid" ] || die "$ENV_FILE is not owned by $(id -un)"
}

# Sentry cron check-in (HTTP check-ins, the DSN of the API): creates or updates the monitor with the
# schedule of the timer. Best effort: Sentry being down never fails the backup, and the URL holds
# the public key of the DSN, so it is not printed.
checkin() {
  local status="$1" dsn environment key host project
  dsn="$(setting SENTRY_DSN_API)"
  environment="$(setting SENTRY_ENVIRONMENT)"
  [[ "$dsn" =~ ^(https?)://([^/@]+)@([^/]+)/([0-9]+)$ ]] || return 0
  key="${BASH_REMATCH[2]}"
  host="${BASH_REMATCH[1]}://${BASH_REMATCH[3]}"
  project="${BASH_REMATCH[4]}"
  local body
  body="$(jq -cn --arg status "$status" --arg environment "${environment:-production}" \
    --arg schedule "$SCHEDULE_MINUTE $SCHEDULE_HOUR * * *" \
    '{status: $status, environment: $environment, monitor_config: {schedule: {type: "crontab",
      value: $schedule}, timezone: "UTC", checkin_margin: 90, max_runtime: 60}}')"
  if curl -fsS --max-time 10 -o /dev/null -X POST -H 'Content-Type: application/json' --data "$body" \
    -K - <<<"url = \"$host/api/$project/cron/$MONITOR/$key/\"" 2>/dev/null; then
    log "Sentry check-in $MONITOR: $status"
  else
    log "Sentry check-in $MONITOR: not sent (Sentry unreachable); the backup outcome above stands"
  fi
}

cmd_run() {
  local mode="${1-}"
  case "$mode" in "" | --before-deploy) ;; *) die "usage: backup.sh run [--before-deploy]" ;; esac
  check_env_file
  # The first deploy: no release has run, there is no database to back up yet.
  if [ "$mode" = --before-deploy ] && [ ! -s "$DEPLOY_DIR/current" ]; then
    log "no release of $PROJECT has run yet (first deploy): nothing to back up"
    return 0
  fi
  local tool
  for tool in age curl openssl jq; do
    command -v "$tool" >/dev/null || die "$tool is not installed (as root: apt install $tool)"
  done

  local container
  container="$(docker ps --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.service=postgres" --format '{{.Names}}' | head -n 1)"
  if [ -z "$container" ]; then
    checkin error
    die "no running postgres container of project $PROJECT; nothing was backed up"
  fi

  local endpoint region bucket path_style key_id recipient
  endpoint="$(setting BACKUP_S3_ENDPOINT)"
  region="$(setting BACKUP_REGION)"
  bucket="$(setting BACKUP_BUCKET)"
  path_style="$(setting BACKUP_FORCE_PATH_STYLE)"
  key_id="$(setting BACKUP_KEY_ID)"
  recipient="$(setting BACKUP_AGE_RECIPIENT)"
  local name
  for name in endpoint region bucket key_id recipient; do
    [ -n "${!name}" ] || die "the env file has no backup settings (make-env.sh with DEPLOY_ENV=production)"
  done
  [ -n "$(setting BACKUP_APPLICATION_KEY)" ] || die "the env file has no BACKUP_APPLICATION_KEY"

  local work object file url started
  started="$(date +%s)"
  work="$(mktemp -d "$DEPLOY_DIR/.backup.XXXXXX")"
  # shellcheck disable=SC2064 # the directory is fixed now
  trap "rm -rf '$work'" EXIT
  object="$PREFIX/sfa-$(date -u +%Y-%m-%dT%H%M%SZ).dump.age"
  file="$work/backup.dump.age"

  # pg_dump inside the container (same major version as the server), as the superuser over the
  # local socket: no password on any command line. pipefail fails the run if pg_dump fails.
  if ! docker exec "$container" pg_dump --username=postgres --dbname=sfa --format=custom |
    age --encrypt --recipient "$recipient" --output "$file"; then
    checkin error
    die "pg_dump or encryption failed; nothing was uploaded"
  fi
  local size
  size="$(stat -c '%s' "$file")"
  # An encrypted empty dump is a few hundred bytes; a real one of an empty schema is far more.
  [ "$size" -gt 1024 ] || { checkin error; die "the dump is suspiciously small ($size bytes); nothing was uploaded"; }

  if [ "$path_style" = true ]; then
    url="$endpoint/$bucket/$object"
  else
    url="${endpoint/:\/\//://$bucket.}/$object"
  fi
  # S3 signature v4 by curl. Content-MD5: S3 requires it for an upload under Object Lock retention
  # (the default retention of the backup bucket), and the store checks the bytes it got.
  local md5
  md5="$(openssl dgst -md5 -binary "$file" | base64)"
  if ! curl -fsS --max-time 600 --retry 3 --retry-all-errors --retry-delay 10 -o /dev/null \
    -H "Content-MD5: $md5" --aws-sigv4 "aws:amz:$region:s3" -T "$file" -K - <<<"user = \"$key_id:$(setting BACKUP_APPLICATION_KEY)\"
url = \"$url\""; then
    checkin error
    die "upload to the backup bucket $bucket failed (key, bucket, endpoint or network)"
  fi
  printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$object" "$size" >"$DEPLOY_DIR/backup.last"
  log "uploaded $object to $bucket ($size bytes, $(($(date +%s) - started)) s)"
  checkin ok
}

cmd_install() {
  check_env_file
  command -v age >/dev/null || die "age is not installed (as root: apt install age)"
  local bin="$DEPLOY_DIR/bin" units="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  mkdir -p "$bin" "$units"
  install -m 700 "${BASH_SOURCE[0]}" "$bin/backup.sh.new"
  mv "$bin/backup.sh.new" "$bin/backup.sh"
  cat >"$units/octosfa-backup.service" <<EOF
# Written by infra/production/backup.sh install (ADR-0144). Do not edit: the next deploy rewrites it.
[Unit]
Description=OctoSFA database backup to the backup bucket

[Service]
Type=oneshot
Environment=DEPLOY_DIR=$DEPLOY_DIR
ExecStart=/bin/bash $bin/backup.sh run
EOF
  cat >"$units/octosfa-backup.timer" <<EOF
# Written by infra/production/backup.sh install (ADR-0144). Do not edit: the next deploy rewrites it.
[Unit]
Description=Daily OctoSFA database backup

[Timer]
OnCalendar=*-*-* $(printf '%02d:%02d' "$SCHEDULE_HOUR" "$SCHEDULE_MINUTE"):00 UTC
Persistent=true
RandomizedDelaySec=5m

[Install]
WantedBy=timers.target
EOF
  if [ "${BACKUP_NO_SYSTEMD-}" = 1 ]; then
    log "units written to $units (systemd not touched: BACKUP_NO_SYSTEMD=1)"
    return 0
  fi
  export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$uid}"
  systemctl --user daemon-reload
  systemctl --user enable --now octosfa-backup.timer >/dev/null
  log "daily backup timer is on: $(systemctl --user list-timers octosfa-backup.timer --no-legend | awk '{print $1, $2, $3}')"
  if [ -f "$DEPLOY_DIR/backup.last" ]; then
    log "last backup: $(cat "$DEPLOY_DIR/backup.last")"
  fi
}

case "${1-}" in
  run) cmd_run "${2-}" ;;
  install) cmd_install ;;
  *) die "usage: backup.sh run [--before-deploy] | install" ;;
esac
