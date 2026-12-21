#!/usr/bin/env bash
# Integration test of the database backups of production (ADR-0144) against the local Docker, as CI
# runs it: a Postgres container of a compose project, MinIO standing in for the B2 backup bucket with
# a write-only key, the env file of make-env.sh with DEPLOY_ENV=production, a fake Sentry that
# records the cron check-ins. Then the restore of docs/runbooks/db-restore.md: the dump is read with
# the root key of MinIO, decrypted with the private age key and restored into a separate database.
# Usage (repository root): infra/production/backup.test.sh      needs docker, age, curl, jq, python3
# Leaves nothing behind: own containers, temporary dir.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

PROJECT="octosfa-backup-test"
WORK="$(mktemp -d)"
DEPLOY_DIR="$WORK/$PROJECT"
LOG="$WORK/backup.log"
MINIO_PORT="${BACKUP_TEST_MINIO_PORT:-18310}"
SENTRY_PORT="${BACKUP_TEST_SENTRY_PORT:-18311}"
PG="$PROJECT-postgres-1"
MINIO="$PROJECT-minio"
MINIO_IMAGE="bitnamilegacy/minio:2025.7.23-debian-12-r3" # as infra/compose.yaml
PG_IMAGE="postgres:16.10-alpine"                          # as infra/staging/compose.yaml

rnd() { head -c 18 /dev/urandom | base64 | tr -d '/+='; }
fail() {
  echo "BACKUP TEST FAIL: $*" >&2
  echo "--- backup log (tail)" >&2
  tail -n 30 "$LOG" >&2 || true
  exit 1
}
step() { echo "== $*"; }

sentry_pid=""
cleanup() {
  [ -z "$sentry_pid" ] || kill "$sentry_pid" 2>/dev/null || true
  docker rm -f "$PG" "$MINIO" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

for tool in docker age age-keygen curl jq python3; do
  command -v "$tool" >/dev/null || fail "$tool is not installed"
done
mkdir -p "$DEPLOY_DIR"

# Test-only values, random per run. The env file is built by make-env.sh exactly as on deploy.
DEPLOY_ENV=production
POSTGRES_PASSWORD="pg-$(rnd)"
SFA_OWNER_DB_PASSWORD="owner-$(rnd)"
SFA_APP_DB_PASSWORD="app-$(rnd)"
SFA_PLATFORM_DB_PASSWORD="platform-$(rnd)"
JWT_SECRET="jwt-$(rnd)$(rnd)"
DB_KEY_SECRET="$(head -c 32 /dev/urandom | base64)"
PLATFORM_ADMIN_EMAIL="admin-$(rnd | tr '[:upper:]' '[:lower:]')@backup.test"
PLATFORM_ADMIN_PASSWORD="admin-$(rnd)"
SENTRY_KEY="k$(rnd | tr '[:upper:]' '[:lower:]')"
SENTRY_DSN_API="https://$SENTRY_KEY@127.0.0.1:$SENTRY_PORT/42"
API_LOCAL_PORT=18320
ADMIN_LOCAL_PORT=18321
ADMIN_ORIGIN=https://sfa.backup.test
key_id="$(rnd)"
B2_KEY_ID="photos${key_id:0:10}"
B2_APPLICATION_KEY="photo-$(rnd)"
B2_BUCKET_PHOTOS=octosfa-test-photos
backup_id="$(rnd)"
BACKUP_B2_KEY_ID="backup${backup_id:0:10}"
BACKUP_B2_APPLICATION_KEY="backup-$(rnd)"
B2_BUCKET_BACKUPS=octosfa-test-backups
B2_S3_ENDPOINT="http://127.0.0.1:$MINIO_PORT"
B2_REGION=us-east-1
S3_FORCE_PATH_STYLE=true
export DEPLOY_ENV POSTGRES_PASSWORD SFA_OWNER_DB_PASSWORD SFA_APP_DB_PASSWORD SFA_PLATFORM_DB_PASSWORD \
  JWT_SECRET DB_KEY_SECRET PLATFORM_ADMIN_EMAIL PLATFORM_ADMIN_PASSWORD SENTRY_KEY SENTRY_DSN_API \
  API_LOCAL_PORT ADMIN_LOCAL_PORT ADMIN_ORIGIN B2_KEY_ID B2_APPLICATION_KEY B2_BUCKET_PHOTOS \
  BACKUP_B2_KEY_ID BACKUP_B2_APPLICATION_KEY B2_BUCKET_BACKUPS B2_S3_ENDPOINT B2_REGION S3_FORCE_PATH_STYLE
MINIO_ROOT_PASSWORD="root-$(rnd)"
export MINIO_ROOT_PASSWORD
# X25519, as the server's age (1.0) needs: age 1.4+ makes a post-quantum key without -pq=false,
# older age-keygen does not know the flag.
age-keygen -pq=false -o "$WORK/age.key" 2>/dev/null || age-keygen -o "$WORK/age.key" 2>/dev/null
BACKUP_AGE_RECIPIENT="$(age-keygen -y "$WORK/age.key")"
export BACKUP_AGE_RECIPIENT
SECRET_NAMES=(POSTGRES_PASSWORD BACKUP_B2_APPLICATION_KEY BACKUP_B2_KEY_ID B2_APPLICATION_KEY SENTRY_KEY
  MINIO_ROOT_PASSWORD JWT_SECRET DB_KEY_SECRET)

step "env file of production: backup settings written, refused without them"
(umask 077 && bash "$ROOT/infra/staging/make-env.sh" >"$DEPLOY_DIR/.env") || fail "make-env.sh refused production settings"
for line in "SENTRY_ENVIRONMENT='production'" "BACKUP_BUCKET='$B2_BUCKET_BACKUPS'" \
  "BACKUP_KEY_ID='$BACKUP_B2_KEY_ID'" "BACKUP_AGE_RECIPIENT='$BACKUP_AGE_RECIPIENT'" \
  "BACKUP_S3_ENDPOINT='$B2_S3_ENDPOINT'" "BACKUP_FORCE_PATH_STYLE='true'"; do
  grep -qxF "$line" "$DEPLOY_DIR/.env" || fail "env file has no line ${line%%=*}"
done
# The fake Sentry listens on plain HTTP; make-env.sh accepts only https DSNs.
sed -i "s|^SENTRY_DSN_API='https://|SENTRY_DSN_API='http://|" "$DEPLOY_DIR/.env"
bad_env() {
  local message="$1"
  shift
  if env "$@" bash "$ROOT/infra/staging/make-env.sh" >/dev/null 2>"$WORK/err"; then fail "make-env.sh accepted $*"; fi
  grep -qF "$message" "$WORK/err" || fail "make-env.sh does not say '$message' for $*"
  for arg in "$@"; do
    [[ "$arg" == *=* ]] || continue
    if grep -qF -- "${arg#*=}" "$WORK/err"; then fail "make-env.sh printed the value of ${arg%%=*}"; fi
  done
}
for name in BACKUP_B2_KEY_ID BACKUP_B2_APPLICATION_KEY B2_BUCKET_BACKUPS BACKUP_AGE_RECIPIENT; do
  bad_env "production env: $name is not set" -u "$name"
done
bad_env "BACKUP_AGE_RECIPIENT must be an age public key" BACKUP_AGE_RECIPIENT="age1$(rnd)"
bad_env "B2_BUCKET_BACKUPS must not be the photo bucket" B2_BUCKET_BACKUPS="$B2_BUCKET_PHOTOS"
bad_env "BACKUP_B2_KEY_ID must be a key of its own" BACKUP_B2_KEY_ID="$B2_KEY_ID"
bad_env "BACKUP_B2_APPLICATION_KEY must be a B2 key" BACKUP_B2_APPLICATION_KEY="key\"$(rnd)"
bad_env "DEPLOY_ENV must be staging or production" DEPLOY_ENV="prod$(rnd)"
# Staging is as before: no backup settings needed or written.
env -u BACKUP_B2_KEY_ID DEPLOY_ENV=staging bash "$ROOT/infra/staging/make-env.sh" >"$WORK/staging.env" ||
  fail "make-env.sh needs backup settings on staging"
if grep '^BACKUP_' "$WORK/staging.env" >/dev/null; then fail "staging env file has backup settings"; fi
grep -qx "SENTRY_ENVIRONMENT='staging'" "$WORK/staging.env" || fail "staging env file is not SENTRY_ENVIRONMENT=staging"
env -u DEPLOY_ENV bash "$ROOT/infra/staging/make-env.sh" | grep -x "SENTRY_ENVIRONMENT='staging'" >/dev/null ||
  fail "make-env.sh without DEPLOY_ENV is not staging"
# The compose file takes the environment from the env file, for the API and the worker.
config="$(API_IMAGE=x ADMIN_IMAGE=x docker compose --project-name "$PROJECT" --env-file "$DEPLOY_DIR/.env" \
  -f "$ROOT/infra/staging/compose.yaml" config --format json)" || fail "compose config with the production env file"
[ "$(jq -r '[.services.api.environment.SENTRY_ENVIRONMENT, .services.worker.environment.SENTRY_ENVIRONMENT] | join(" ")' <<<"$config")" = \
  "production production" ] || fail "API and worker are not SENTRY_ENVIRONMENT=production"
if jq -r '.services[].environment // {} | keys[]' <<<"$config" | grep -E '^BACKUP_' >/dev/null; then
  fail "a container of compose.yaml gets a backup setting"
fi
unset config

step "Postgres of the project with data, MinIO with a write-only key on the backup bucket, fake Sentry"
docker run -d --name "$PG" --label com.docker.compose.project="$PROJECT" \
  --label com.docker.compose.service=postgres -e POSTGRES_USER=postgres -e POSTGRES_DB=sfa \
  -e POSTGRES_PASSWORD "$PG_IMAGE" >/dev/null
docker run -d --name "$MINIO" -p "127.0.0.1:$MINIO_PORT:9000" -e MINIO_ROOT_USER=root -e MINIO_ROOT_PASSWORD \
  "$MINIO_IMAGE" >/dev/null
python3 -I -c '
import http.server, sys
log = open(sys.argv[2], "a", buffering=1)
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("content-length", 0))).decode()
        log.write(self.path + " " + body + "\n")
        self.send_response(202); self.end_headers()
    def log_message(self, *a): pass
http.server.HTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
' "$SENTRY_PORT" "$WORK/sentry.log" &
sentry_pid=$!
for i in $(seq 1 60); do
  # Over TCP: the image's init runs a temporary server on the socket only, before `sfa` exists.
  docker exec "$PG" psql -h 127.0.0.1 -U postgres -d sfa -qtAc 'SELECT 1' >/dev/null 2>&1 && break
  [ "$i" -lt 60 ] || fail "Postgres did not start"
  sleep 1
done
psql_su() { docker exec "$PG" psql -qtA -v ON_ERROR_STOP=1 -U postgres -d "${2:-sfa}" -c "$1"; }
# Roles are cluster-wide, as on the server; RLS and grants must survive the restore.
psql_su "CREATE ROLE sfa_app NOLOGIN; CREATE TABLE visits (id int PRIMARY KEY, tenant text, note text);
  INSERT INTO visits SELECT g, 't' || (g % 3), md5(g::text) FROM generate_series(1, 5000) g;
  ALTER TABLE visits ENABLE ROW LEVEL SECURITY;
  CREATE POLICY tenant_only ON visits TO sfa_app USING (tenant = current_setting('app.tenant', true));
  GRANT SELECT ON visits TO sfa_app;" >/dev/null || fail "seed of the database"
for i in $(seq 1 90); do
  docker logs "$MINIO" 2>&1 | grep '\*\* Starting MinIO \*\*' >/dev/null && break
  [ "$i" -lt 90 ] || fail "MinIO did not start"
  sleep 1
done
for i in $(seq 1 30); do
  docker exec "$MINIO" sh -c 'mc --quiet alias set local http://127.0.0.1:9000 root "$MINIO_ROOT_PASSWORD"' \
    >/dev/null 2>&1 && break
  [ "$i" -lt 30 ] || fail "MinIO does not answer"
  sleep 1
done
mc() { docker exec -e BACKUP_B2_KEY_ID -e BACKUP_B2_APPLICATION_KEY "$MINIO" sh -c "mc --quiet $1"; }
# Bitnami MinIO restarts once on start (infra/CLAUDE.md): retry until the bucket is there.
for i in $(seq 1 30); do
  mc "mb --ignore-existing --with-lock local/$B2_BUCKET_BACKUPS" >/dev/null 2>&1 && break
  [ "$i" -lt 30 ] || fail "bucket"
  sleep 1
done
# Object Lock as on B2 (ADR-0144 п. 5): governance, 30 days by default for every new version.
mc "retention set --default GOVERNANCE 30d local/$B2_BUCKET_BACKUPS" >/dev/null || fail "default retention"
# Write only, like the B2 key of type «Write Only» (capability writeFiles): no list, read or delete.
printf '{"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Action": ["s3:PutObject"],
  "Resource": ["arn:aws:s3:::%s/*"]}]}' "$B2_BUCKET_BACKUPS" |
  docker exec -i "$MINIO" sh -c 'cat > /tmp/backup-write.json'
mc "admin policy create local backup-write /tmp/backup-write.json" >/dev/null || fail "policy"
# shellcheck disable=SC2016 # expanded by the shell of the container
mc 'admin user add local "$BACKUP_B2_KEY_ID" "$BACKUP_B2_APPLICATION_KEY"' >/dev/null || fail "user"
# shellcheck disable=SC2016
mc 'admin policy attach local backup-write --user "$BACKUP_B2_KEY_ID"' >/dev/null || fail "attach"

backup() { env -u BACKUP_B2_APPLICATION_KEY -u BACKUP_B2_KEY_ID -u POSTGRES_PASSWORD \
  DEPLOY_DIR="$DEPLOY_DIR" bash "$ROOT/infra/production/backup.sh" "$@" >>"$LOG" 2>&1; }

# The curl of the host must not sign the upload: before 7.86 it signs -T as an empty body (B2: 403,
# Ubuntu 22.04 has 7.81). This curl refuses --aws-sigv4 like that one; the check-in still uses it.
mkdir -p "$WORK/old-curl"
cat >"$WORK/old-curl/curl" <<EOF
#!/usr/bin/env bash
for arg in "\$@"; do
  [ "\$arg" != --aws-sigv4 ] || { echo "curl: (22) The requested URL returned error: 403" >&2; exit 22; }
done
exec $(command -v curl) "\$@"
EOF
chmod +x "$WORK/old-curl/curl"

step "backup: dump, encrypted, uploaded with the write-only key by the curl image, not the host's curl; check-in ok"
PATH="$WORK/old-curl:$PATH" backup run || fail "backup run failed (the upload used the curl of the host?)"
object="$(awk '{print $2}' "$DEPLOY_DIR/backup.last")"
[[ "$object" =~ ^db/sfa-[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z\.dump\.age$ ]] || fail "object name '$object'"
grep -q "uploaded $object to $B2_BUCKET_BACKUPS" "$LOG" || fail "no upload message"
mc "ls local/$B2_BUCKET_BACKUPS/db/" | grep -F "${object#db/}" >/dev/null || fail "object is not in the bucket"
grep -F "/api/42/cron/db-backup/$SENTRY_KEY/ " "$WORK/sentry.log" | tail -n 1 >"$WORK/checkin" ||
  fail "no Sentry check-in"
jq -e '.status == "ok" and .environment == "production" and .monitor_config.schedule.value == "30 1 * * *"
  and .monitor_config.timezone == "UTC"' <<<"$(cut -d' ' -f2- "$WORK/checkin")" >/dev/null ||
  fail "check-in: $(cut -d' ' -f2- "$WORK/checkin")"

step "Object Lock: the upload with Content-MD5 got governance retention, no delete without bypass"
mc "retention info local/$B2_BUCKET_BACKUPS/$object" | grep -i governance >/dev/null ||
  fail "the uploaded dump has no governance retention"
version="$(mc "ls --versions --json local/$B2_BUCKET_BACKUPS/$object" | jq -r .versionId | head -n 1)"
[ -n "$version" ] && [ "$version" != null ] || fail "no version id of the dump"
# Even the root key of the store cannot delete a retained version without the governance bypass.
code="$(curl -s -o "$WORK/delete.xml" -w '%{http_code}' -X DELETE --aws-sigv4 "aws:amz:us-east-1:s3" \
  -K - <<<"user = \"root:$MINIO_ROOT_PASSWORD\"
url = \"$B2_S3_ENDPOINT/$B2_BUCKET_BACKUPS/$object?versionId=$version\"")"
# MinIO answers 400 «Object is WORM protected», AWS and B2 403: a refusal either way.
case "$code" in 400 | 403) ;; *) fail "deleting a retained version of the dump without bypass answered HTTP $code" ;; esac
grep -qi "WORM\|retention\|lock" "$WORK/delete.xml" || fail "the delete was refused, but not for the retention"
mc "stat local/$B2_BUCKET_BACKUPS/$object" >/dev/null || fail "the dump is gone"

step "the write-only key cannot read the backups back"
code="$(curl -s -o /dev/null -w '%{http_code}' --aws-sigv4 "aws:amz:us-east-1:s3" \
  -K - <<<"user = \"$BACKUP_B2_KEY_ID:$BACKUP_B2_APPLICATION_KEY\"
url = \"$B2_S3_ENDPOINT/$B2_BUCKET_BACKUPS/$object\"")"
[ "$code" = 403 ] || fail "the backup key reads the backup (HTTP $code)"

step "restore (runbook db-restore.md): download, decrypt, pg_restore into a separate database, compare"
mc "cat local/$B2_BUCKET_BACKUPS/$object" >"$WORK/backup.dump.age" || fail "download"
if head -c 200 "$WORK/backup.dump.age" | grep -a PGDMP >/dev/null; then fail "the uploaded dump is not encrypted"; fi
age --decrypt --identity "$WORK/age.key" --output "$WORK/backup.dump" "$WORK/backup.dump.age" || fail "decrypt"
docker cp "$WORK/backup.dump" "$PG:/tmp/backup.dump" >/dev/null
psql_su "CREATE DATABASE sfa_restore_check" >/dev/null
docker exec "$PG" pg_restore --username=postgres --dbname=sfa_restore_check --exit-on-error /tmp/backup.dump ||
  fail "pg_restore"
for db in sfa sfa_restore_check; do
  psql_su "SELECT count(*), md5(string_agg(note, ',' ORDER BY id)) FROM visits" "$db"
done >"$WORK/compare"
[ "$(sort -u "$WORK/compare" | wc -l)" = 1 ] || fail "restored data differs: $(cat "$WORK/compare")"
[ "$(psql_su "SELECT relrowsecurity FROM pg_class WHERE relname = 'visits'" sfa_restore_check)" = t ] ||
  fail "RLS is off after the restore"
[ "$(psql_su "SELECT count(*) FROM pg_policies WHERE policyname = 'tenant_only'" sfa_restore_check)" = 1 ] ||
  fail "the policy is lost in the restore"
psql_su "DROP DATABASE sfa_restore_check" >/dev/null

step "wrong key: the run fails, says why without values, check-in error"
cp "$DEPLOY_DIR/.env" "$WORK/env.bak"
wrong="wrong-$(rnd)"
sed -i "s|^BACKUP_APPLICATION_KEY=.*|BACKUP_APPLICATION_KEY='$wrong'|" "$DEPLOY_DIR/.env"
: >"$LOG.case"
if LOG="$LOG.case" backup run; then fail "backup with a wrong key succeeded"; fi
cat "$LOG.case" >>"$LOG"
grep -q "upload to the backup bucket $B2_BUCKET_BACKUPS failed" "$LOG.case" || fail "no upload failure message"
if grep -qF "$wrong" "$LOG.case"; then fail "the wrong key was printed"; fi
[ "$(tail -n 1 "$WORK/sentry.log" | cut -d' ' -f2- | jq -r .status)" = error ] || fail "no error check-in"
cp "$WORK/env.bak" "$DEPLOY_DIR/.env"

step "env file 644 refused; Sentry down does not fail the backup"
chmod 644 "$DEPLOY_DIR/.env"
if backup run; then fail "backup with a world-readable env file succeeded"; fi
grep -q "must have mode 600" "$LOG" || fail "no message about the env file mode"
chmod 600 "$DEPLOY_DIR/.env"
kill "$sentry_pid"
wait "$sentry_pid" 2>/dev/null || true
sentry_pid=""
backup run || fail "backup failed while Sentry is down"
grep -q "Sentry check-in db-backup: not accepted" "$LOG" || fail "no message about the missed check-in"

step "before a deploy: the first one (no current) is skipped, a stopped Postgres on a later one fails"
docker stop "$PG" >/dev/null
backup run --before-deploy || fail "run --before-deploy failed on the first deploy"
grep -q "(first deploy): nothing to back up" "$LOG" || fail "no message about the first deploy"
echo r1 >"$DEPLOY_DIR/current"
: >"$LOG.case"
if LOG="$LOG.case" backup run --before-deploy; then fail "backup before a deploy succeeded with Postgres stopped"; fi
cat "$LOG.case" >>"$LOG"
grep -q "no running postgres container of project $PROJECT" "$LOG.case" || fail "no message about the stopped postgres"
if grep -q "first deploy" "$LOG.case"; then fail "a stopped Postgres was taken for the first deploy"; fi
if backup run; then fail "backup without postgres succeeded"; fi

step "install: script in bin/, daily timer and service of the user"
mkdir -p "$DEPLOY_DIR/releases/r1"
cp "$ROOT/infra/production/backup.sh" "$DEPLOY_DIR/releases/r1/"
env -u DEPLOY_DIR BACKUP_NO_SYSTEMD=1 XDG_CONFIG_HOME="$WORK/config" \
  bash "$DEPLOY_DIR/releases/r1/backup.sh" install >>"$LOG" 2>&1 || fail "install failed"
[ -x "$DEPLOY_DIR/bin/backup.sh" ] || fail "no bin/backup.sh"
units="$WORK/config/systemd/user"
grep -qx "ExecStart=/bin/bash $DEPLOY_DIR/bin/backup.sh run" "$units/octosfa-backup.service" || fail "service ExecStart"
grep -qx "Environment=DEPLOY_DIR=$DEPLOY_DIR" "$units/octosfa-backup.service" || fail "service DEPLOY_DIR"
grep -qx "OnCalendar=\*-\*-\* 01:30:00 UTC" "$units/octosfa-backup.timer" || fail "timer OnCalendar"
grep -qx "Persistent=true" "$units/octosfa-backup.timer" || fail "timer is not persistent"
if command -v systemd-analyze >/dev/null; then
  systemd-analyze calendar '*-*-* 01:30:00 UTC' >/dev/null || fail "OnCalendar is not valid"
fi

step "no secret values in the output"
bash "$ROOT/infra/staging/scan-log.sh" "$LOG" "${SECRET_NAMES[@]}" || fail "secret values in the backup log"

echo "BACKUP TEST OK"
