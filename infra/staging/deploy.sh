#!/usr/bin/env bash
# Deploy of staging (ADR-0010) and of the pilot production (ADR-0144) on the server, run as `deploy`
# with its rootless Docker, normally by .github/workflows/deploy-staging.yml or deploy-production.yml
# (both through deploy-server.yml). Layout of DEPLOY_DIR (~/octosfa-staging, ~/octosfa-production):
#   .env                 secrets and ports, mode 600 (written by the workflow, ADR-0006)
#   releases/<release>/  this script, compose.yaml, owner.sql of a release (<release> = commit sha)
#   current, previous    the running release and the one before it
# Images are octosfa-api:<release> and octosfa-admin:<release>, loaded with `load`. The API image
# also runs the mart worker (service `worker`, task 5.2, ADR-0064).
#
#   deploy.sh load             load images from stdin (output of `docker save`, gzip is fine)
#   deploy.sh up <release>     photo bucket reachable from the server (before anything changes);
#                              migrations; the new API must start in a throwaway container;
#                              then API, worker and admin of <release> and the checks of S0-S4; on a failed
#                              rollout or check the previous release is started again
#   deploy.sh rollback         `up` of the previous release
#   deploy.sh verify           checks of S0-S4 on the running release
#
# Never prints the env file or secret values.
set -euo pipefail

# The deploy directory is the one this script was uploaded to (<dir>/releases/<release>/deploy.sh),
# so a command typed on the server acts on its own environment; elsewhere — ~/octosfa-staging.
# The compose project is named after the directory: octosfa-staging, octosfa-production.
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "$(basename "$(dirname "$script_dir")")" = releases ]; then
  default_dir="$(dirname "$(dirname "$script_dir")")"
else
  default_dir="$HOME/octosfa-staging"
fi
DEPLOY_DIR="${DEPLOY_DIR:-$default_dir}"
PROJECT="${COMPOSE_PROJECT:-$(basename "$DEPLOY_DIR")}"
ENV_FILE="$DEPLOY_DIR/.env"
# Releases kept on the server (directories and images) besides the current and the previous one.
KEEP="${KEEP_RELEASES:-3}"
WAIT_SECONDS="${WAIT_SECONDS:-120}"

# Rootless Docker of this user: a non-interactive SSH session does not set DOCKER_HOST.
uid="$(id -u)"
if [ -z "${DOCKER_HOST-}" ] && [ -S "/run/user/$uid/docker.sock" ]; then
  export DOCKER_HOST="unix:///run/user/$uid/docker.sock"
fi

log() { printf '[deploy] %s\n' "$*"; }
die() {
  printf '[deploy] ERROR: %s\n' "$*" >&2
  exit 1
}

valid_release() { [[ "$1" =~ ^[A-Za-z0-9._-]+$ ]]; }

# docker compose for <release>: its compose file and images, the shared env file.
dc() {
  local release="$1"
  shift
  API_IMAGE="octosfa-api:$release" ADMIN_IMAGE="octosfa-admin:$release" \
    docker compose --project-name "$PROJECT" --env-file "$ENV_FILE" \
    -f "$DEPLOY_DIR/releases/$release/compose.yaml" "$@"
}

# A non-secret setting from the env file (ports), without loading the file into the shell.
setting() { sed -n "s/^$1='\\([0-9]*\\)'\$/\\1/p" "$ENV_FILE"; }

check_env_file() {
  [ -f "$ENV_FILE" ] || die "$ENV_FILE does not exist"
  local mode owner
  mode="$(stat -c '%a' "$ENV_FILE")"
  owner="$(stat -c '%u' "$ENV_FILE")"
  [ "$mode" = 600 ] || die "$ENV_FILE has mode $mode, expected 600"
  [ "$owner" = "$(id -u)" ] || die "$ENV_FILE is not owned by $(id -un)"
}

# API /health and the admin page on their 127.0.0.1 ports (what the server's nginx proxies to).
healthy() {
  local api admin
  api="$(setting API_LOCAL_PORT)"
  admin="$(setting ADMIN_LOCAL_PORT)"
  for _ in $(seq 1 15); do
    if curl -fsS --max-time 5 -o /dev/null "http://127.0.0.1:$api/health" &&
      curl -fsS --max-time 5 -o /dev/null "http://127.0.0.1:$admin/login"; then
      return 0
    fi
    sleep 2
  done
  return 1
}

# Releases before task 5.2 have no worker: rollback to them must still work, and stops ours.
has_worker() { grep -q '^  worker:' "$DEPLOY_DIR/releases/$1/compose.yaml"; }
# Valkey comes with task 5.2 too; an older release leaves it running, like Postgres.
has_valkey() { grep -q '^  valkey:' "$DEPLOY_DIR/releases/$1/compose.yaml"; }

rollout() {
  local release="$1" services=(api admin)
  if has_worker "$release"; then
    services+=(worker)
  else
    # Not in that compose file, so `up` would leave the worker of a newer release running.
    docker ps -aq --filter "label=com.docker.compose.project=$PROJECT" \
      --filter "label=com.docker.compose.service=worker" | xargs -r docker rm -f >/dev/null
  fi
  dc "$release" up --detach --wait --wait-timeout "$WAIT_SECONDS" "${services[@]}" && healthy
}

# The new API in a throwaway container (same env and network, no published port) must answer
# /health before the running one is replaced: a release that cannot start never takes staging down.
precheck() {
  local release="$1" name="$PROJECT-api-precheck" waited=0
  docker rm -f "$name" >/dev/null 2>&1 || true
  dc "$release" run --detach --no-deps --name "$name" api >/dev/null || return 1
  until docker exec "$name" node -e \
    "fetch('http://127.0.0.1:3000/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" \
    >/dev/null 2>&1; do
    if [ "$(docker inspect -f '{{.State.Running}}' "$name" 2>/dev/null)" != true ] || [ "$waited" -ge "$WAIT_SECONDS" ]; then
      printf '[deploy] new API did not become healthy, its last log lines:\n' >&2
      docker logs --tail 30 "$name" >&2 2>&1 || true
      docker rm -f "$name" >/dev/null 2>&1 || true
      return 1
    fi
    sleep 2
    waited=$((waited + 2))
  done
  docker rm -f "$name" >/dev/null
}

# Releases before task 1.13 have no photo storage: rollback to them must still work.
has_photo_storage() { grep -q '^  storage-check:' "$DEPLOY_DIR/releases/$1/compose.yaml"; }

# HEAD of the photo bucket from this server with the keys of the API (task 1.13). The command
# prints the bucket name and why it failed; never the keys.
check_photo_storage() {
  local release="$1"
  if ! has_photo_storage "$release"; then
    log "photo storage: release $release has none, not checked"
    return 0
  fi
  dc "$release" run --rm --no-TTY storage-check
}

create_platform_admin() {
  local release="$1" out status=0
  # The command prints the email; keep it out of the deploy log.
  out="$(dc "$release" run --rm --no-TTY platform-admin 2>&1)" || status=$?
  if [ "$status" -ne 0 ]; then
    die "first Platform admin: command failed (exit $status); its output names the email, so it is not shown here: run the platform-admin service by hand (infra/CLAUDE.md)"
  fi
  if grep -q '^created Platform admin' <<<"$out"; then
    log "first Platform admin created"
  else
    log "first Platform admin already exists, nothing changed"
  fi
}

# Old releases (files and images), failed ones included. Kept: <release> being deployed, current,
# previous and the KEEP newest others.
prune() {
  local deploying="${1-}" current previous keep=0 release
  current="$(cat "$DEPLOY_DIR/current" 2>/dev/null || true)"
  previous="$(cat "$DEPLOY_DIR/previous" 2>/dev/null || true)"
  # Newest first. Release names are [A-Za-z0-9._-] only.
  # shellcheck disable=SC2045
  for release in $(ls -1t "$DEPLOY_DIR/releases"); do
    case "$release" in "$deploying" | "$current" | "$previous") continue ;; esac
    keep=$((keep + 1))
    [ "$keep" -gt "$KEEP" ] || continue
    log "removing old release $release"
    docker image rm "octosfa-api:$release" "octosfa-admin:$release" >/dev/null 2>&1 || true
    rm -rf "${DEPLOY_DIR:?}/releases/$release"
  done
}

cmd_up() {
  local release="${1-}" current
  valid_release "$release" || die "usage: deploy.sh up <release>"
  [ -f "$DEPLOY_DIR/releases/$release/compose.yaml" ] || die "release $release is not uploaded"
  docker image inspect "octosfa-api:$release" "octosfa-admin:$release" >/dev/null 2>&1 ||
    die "images of release $release are not loaded"
  check_env_file
  current="$(cat "$DEPLOY_DIR/current" 2>/dev/null || true)"
  log "release $release (running: ${current:-none})"

  # Nothing has changed yet. Every variable of the release is in the env file (compose names the
  # missing one, never a value); then a release whose API cannot reach its photos is not deployed.
  dc "$release" config --quiet ||
    die "env file has no value for a variable of release $release (named above); nothing was changed, API and admin of ${current:-none} keep running"
  log "photo storage"
  check_photo_storage "$release" ||
    die "photo bucket is not reachable from the server (no access, no such bucket or no network: see above); nothing was changed, API and admin of ${current:-none} keep running"

  prune "$release"

  log "database"
  local stores=(postgres)
  if has_valkey "$release"; then stores+=(valkey); fi
  dc "$release" up --detach --wait --wait-timeout "$WAIT_SECONDS" "${stores[@]}" ||
    die "${stores[*]} not healthy; API and admin were not touched"
  dc "$release" run --rm --no-TTY db-owner || die "schema owner step failed; API and admin were not touched"

  log "migrations"
  dc "$release" run --rm --no-TTY migrate ||
    die "migrations failed; API and admin of ${current:-none} keep running"

  log "new API starts and answers /health (the running one is not touched yet)"
  precheck "$release" || die "release $release does not start; API and admin of ${current:-none} keep running"

  log "rollout of API, worker and admin"
  if ! rollout "$release" || ! verify_release "$release"; then
    printf '[deploy] rollout of %s failed, last API and worker log lines:\n' "$release" >&2
    dc "$release" logs --no-color --tail 30 api >&2 || true
    if has_worker "$release"; then dc "$release" logs --no-color --tail 30 worker >&2 || true; fi
    if [ -n "$current" ] && [ "$current" != "$release" ] && [ -d "$DEPLOY_DIR/releases/$current" ]; then
      log "rolling back to $current"
      { rollout "$current" && verify_release "$current"; } || die "rollout failed and rollback to $current failed too"
      die "rollout of $release failed; $current is running again"
    fi
    die "rollout of $release failed; there is no other release to return to"
  fi
  # Recorded as soon as it runs: later steps must not leave current pointing at another release.
  if [ "$current" != "$release" ]; then
    [ -z "$current" ] || printf '%s\n' "$current" >"$DEPLOY_DIR/previous"
    printf '%s\n' "$release" >"$DEPLOY_DIR/current"
  fi
  log "verify: ports only on 127.0.0.1, API as sfa_app/sfa_platform and worker as sfa_app (no superuser, no BYPASSRLS), photo key only at API and worker, FCM key only at worker, Claude key only at API, env file 600"

  create_platform_admin "$release"
  log "release $release is running"
}

cmd_rollback() {
  local previous
  previous="$(cat "$DEPLOY_DIR/previous" 2>/dev/null || true)"
  [ -n "$previous" ] || die "no previous release recorded"
  cmd_up "$previous"
}

# S0-S4 on the running containers of <release>; prints problems, returns 1 if any.
verify_release() {
  local release="$1" problems=() line mapping usernames count env_names worker_env name
  check_env_file

  # Published ports of this project: only 127.0.0.1 (Postgres: none at all).
  while read -r line; do
    for mapping in $(tr ',' ' ' <<<"${line#* }"); do
      case "$mapping" in
        *"->"*) [[ "$mapping" == 127.0.0.1:* ]] || problems+=("${line%% *} publishes $mapping") ;;
      esac
    done
  done < <(docker ps --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Names}} {{.Ports}}')
  for name in postgres valkey; do
    if docker ps --filter "label=com.docker.compose.project=$PROJECT" \
      --filter "label=com.docker.compose.service=$name" --format '{{.Ports}}' | grep -q -- '->'; then
      problems+=("$name publishes a port")
    fi
  done

  # The API connects as sfa_app and sfa_platform only, never as the owner or the superuser.
  usernames="$(dc "$release" exec -T api node -e \
    'console.log(["DATABASE_URL_APP","DATABASE_URL_PLATFORM"].map((k) => new URL(process.env[k]).username).join(" "))')"
  [ "$usernames" = "sfa_app sfa_platform" ] || problems+=("API connects as '$usernames'")
  count="$(dc "$release" exec -T postgres psql -U postgres -d sfa -tAc \
    "SELECT count(*) FROM pg_roles WHERE rolname IN ('sfa_app', 'sfa_platform')
       AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls")"
  [ "$count" = 2 ] || problems+=("sfa_app / sfa_platform are not plain login roles (superuser or BYPASSRLS)")
  # Secrets of other steps do not reach the API container (names only, values are not read).
  env_names="$(dc "$release" exec -T api node -e 'console.log(Object.keys(process.env).join(" "))')"
  for name in POSTGRES_PASSWORD SFA_OWNER_DB_PASSWORD DATABASE_URL_OWNER DATABASE_URL \
    SFA_APP_DB_PASSWORD SFA_PLATFORM_DB_PASSWORD PLATFORM_ADMIN_PASSWORD FCM_SERVICE_ACCOUNT_JSON; do
    [[ " $env_names " != *" $name "* ]] || problems+=("API container has $name")
  done
  # The worker (task 5.2) connects as sfa_app and has no secret but that connection string.
  if has_worker "$release"; then
    usernames="$(dc "$release" exec -T worker node -e \
      'console.log(new URL(process.env.DATABASE_URL_APP).username)')"
    [ "$usernames" = sfa_app ] || problems+=("worker connects as '$usernames'")
    worker_env="$(dc "$release" exec -T worker node -e 'console.log(Object.keys(process.env).join(" "))')"
    for name in POSTGRES_PASSWORD SFA_OWNER_DB_PASSWORD DATABASE_URL_OWNER DATABASE_URL \
      SFA_APP_DB_PASSWORD SFA_PLATFORM_DB_PASSWORD PLATFORM_ADMIN_PASSWORD DATABASE_URL_PLATFORM \
      JWT_SECRET; do
      [[ " $worker_env " != *" $name "* ]] || problems+=("worker container has $name")
    done
    # Thumbnails (task 5.6, ADR-0067 п. 6): Valkey and the photo storage, in releases that have them.
    if grep -q '^      REDIS_URL: ' "$DEPLOY_DIR/releases/$release/compose.yaml"; then
      for name in REDIS_URL S3_BUCKET_PHOTOS S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY; do
        [[ " $worker_env " == *" $name "* ]] || problems+=("worker container has no $name")
      done
    fi
  fi
  # The photo storage key (task 1.13): the API and the worker (thumbnails, ADR-0067 п. 6) have it;
  # the key of the database key copies (ADR-0042): only the API. No other running service has them.
  if has_photo_storage "$release"; then
    for name in S3_BUCKET_PHOTOS S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY; do
      [[ " $env_names " == *" $name "* ]] || problems+=("API container has no $name")
    done
  fi
  while read -r container service; do
    [ "$service" != api ] || continue
    # Names only: values stay inside the pipe (no grep -q: with pipefail an early exit fails it).
    if [ "$service" != worker ] &&
      docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" |
      cut -d= -f1 | grep -xE 'S3_ACCESS_KEY_ID|S3_SECRET_ACCESS_KEY' >/dev/null; then
      problems+=("${service:-$container} container has the photo storage key")
    fi
    if docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" |
      cut -d= -f1 | grep -x DB_KEY_SECRET >/dev/null; then
      problems+=("${service:-$container} container has DB_KEY_SECRET")
    fi
    # The FCM key (ADR-0117 п. 8): only the worker sends push.
    if [ "$service" != worker ] &&
      docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" |
      cut -d= -f1 | grep -x FCM_SERVICE_ACCOUNT_JSON >/dev/null; then
      problems+=("${service:-$container} container has FCM_SERVICE_ACCOUNT_JSON")
    fi
    # The keys of the webhook secrets (ADR-0134 п. 2): the API seals, the worker opens.
    if [ "$service" != worker ] &&
      docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" |
      cut -d= -f1 | grep -xE 'CONNECTOR_SECRET_KEY|CONNECTOR_SECRET_KEY_PREVIOUS' >/dev/null; then
      problems+=("${service:-$container} container has a connector secret key")
    fi
    # The key of the database backups (ADR-0144): only backup.sh on the server reads it from the
    # env file, no container gets it.
    if docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" |
      cut -d= -f1 | grep -xE 'BACKUP_KEY_ID|BACKUP_APPLICATION_KEY' >/dev/null; then
      problems+=("${service:-$container} container has the backup key")
    fi
    # The key of the Claude API (ADR-0122): only the API asks the model.
    if docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" |
      cut -d= -f1 | grep -x ANTHROPIC_API_KEY >/dev/null; then
      problems+=("${service:-$container} container has ANTHROPIC_API_KEY")
    fi
  done < <(docker ps --filter "label=com.docker.compose.project=$PROJECT" \
    --format '{{.Names}} {{.Label "com.docker.compose.service"}}')

  if [ "${#problems[@]}" -gt 0 ]; then
    printf '[deploy] verify: %s\n' "${problems[@]}" >&2
    return 1
  fi
}

cmd_verify() {
  local release
  release="$(cat "$DEPLOY_DIR/current" 2>/dev/null || true)"
  [ -n "$release" ] || die "no release is running"
  verify_release "$release" || exit 1
  log "verify: ports only on 127.0.0.1, API as sfa_app/sfa_platform and worker as sfa_app (no superuser, no BYPASSRLS), photo key only at API and worker, FCM key only at worker, Claude key only at API, env file 600"
}

case "${1-}" in
  load) docker load ;;
  up) cmd_up "${2-}" ;;
  rollback) cmd_rollback ;;
  verify) cmd_verify ;;
  admin)
    current="$(cat "$DEPLOY_DIR/current" 2>/dev/null || true)"
    [ -n "$current" ] || die "no release is running"
    create_platform_admin "$current"
    ;;
  *) die "usage: deploy.sh load | up <release> | rollback | verify | admin" ;;
esac
