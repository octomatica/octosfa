#!/usr/bin/env bash
# Steps of the load test on the stand (task 7.14, ADR-0093), from infra/loadtest of a copy of the
# repository on the server (the workflow `loadtest.yml` runs them; they work on any Docker host):
#   run.sh up [cpus mem_gb]          Postgres of that size, migrations, the API and the worker
#   run.sh seed [workers] [visit_days] [answer_days]
#                                    project, peak visits, history with its marts (data/, results/)
#   run.sh size <cpus> <mem_gb>      Postgres again with another size, same data
#   run.sh reports <label> [duration] [admins]   k6 reports.js after a minute of warm-up
#   run.sh peak [warmup_min] [peak_min]          k6 peak.js, then the delay of visits into marts
#   run.sh sizes                     size of the database and of its largest tables
# API_IMAGE names the server image (docker load-ed). Results go to results/.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p data results
chmod 777 data results

export API_IMAGE=${API_IMAGE:-octosfa-api:loadtest}
compose() { docker compose -p octosfa-loadtest --env-file .env -f compose.yaml "$@"; }
# k6 exits with 99 when thresholds fail: that is a result to report, not an error of the run.
k6_status() {
  [ "$1" = 0 ] || [ "$1" = 99 ] || { echo "k6 failed with $1" >&2; exit 1; }
}
log() { echo "[$(date -u +%H:%M:%S)] $*" | tee -a results/timings.txt; }
sql() { compose exec -T postgres psql -U postgres -d sfa -v ON_ERROR_STOP=1 -At "$@"; }

# Postgres settings of a node with `cpus` cores and `mem` GB, the usual starting point
# (shared_buffers ¼ of memory, cache ¾); WAL sized for the bulk load of the history.
size_env() {
  local cpus=$1 mem=$2
  local first=0 last=$(($1 - 1))
  {
    grep -v -E '^(DB_CPUSET|DB_MEM_GB|PG_COMMAND)=' .env || true
    echo "DB_CPUSET=$first-$last"
    echo "DB_MEM_GB=$mem"
    echo "PG_COMMAND=postgres -c shared_buffers=$((mem * 256))MB -c effective_cache_size=$((mem * 768))MB" \
      "-c work_mem=32MB -c maintenance_work_mem=$((mem * 64))MB -c max_connections=200" \
      "-c max_wal_size=16GB -c checkpoint_timeout=15min -c random_page_cost=1.1" \
      "-c effective_io_concurrency=200 -c max_worker_processes=$((cpus + 4))" \
      "-c max_parallel_workers=$cpus -c max_parallel_workers_per_gather=$((cpus / 2 > 0 ? cpus / 2 : 1))" \
      "-c max_parallel_maintenance_workers=$((cpus / 2 > 0 ? cpus / 2 : 1)) -c track_io_timing=on"
  } >.env.next
  mv .env.next .env
  chmod 600 .env
}

wait_healthy() {
  for _ in $(seq 1 120); do
    local bad
    bad=$(compose ps --format '{{.Service}} {{.Health}}' | awk '$2 != "" && $2 != "healthy"' || true)
    [ -z "$bad" ] && return 0
    sleep 5
  done
  compose ps
  echo "services are not healthy" >&2
  return 1
}

secrets() {
  [ -f .env ] && return 0
  r() { openssl rand -hex 24; }
  umask 077
  cat >.env <<ENV
POSTGRES_PASSWORD=$(r)
SFA_OWNER_DB_PASSWORD=$(r)
SFA_APP_DB_PASSWORD=$(r)
SFA_PLATFORM_DB_PASSWORD=$(r)
PLATFORM_ADMIN_PASSWORD=$(r)
MINIO_PASSWORD=$(r)
JWT_SECRET=$(r)
DB_KEY_SECRET=$(openssl rand -base64 32)
ENV
}

project() { jq -r ".$1" data/project.json; }

case "${1:-}" in
  up)
    secrets
    size_env "${2:-4}" "${3:-16}"
    log "up: postgres ${2:-4} vCPU / ${3:-16} GB"
    compose up -d --wait postgres valkey minio
    # The schema owner sfa_owner (ADR-0007), as on staging.
    compose exec -T -e PGPASSWORD="$(grep ^SFA_OWNER_DB_PASSWORD= .env | cut -d= -f2)" postgres \
      sh -c 'psql -U postgres -d sfa -v owner_password="$PGPASSWORD" -f /loadtest/owner.sql' >/dev/null
    compose run --rm migrate
    compose run --rm platform-admin
    compose up -d api worker
    wait_healthy
    log "up: done"
    ;;
  seed)
    workers=${2:-1000} visit_days=${3:-365} answer_days=${4:-92}
    log "seed: project of $workers field workers"
    WORKERS=$workers compose run --rm setup | tee results/setup.txt
    until=$(project history_until)
    first=$(date -u -d "$until - $((visit_days - 1)) days" +%F)
    months=$(( ($(date -u -d "$until" +%Y) - $(date -u -d "$first" +%Y)) * 12
               + 10#$(date -u -d "$until" +%m) - 10#$(date -u -d "$first" +%m) + 1 ))
    parts=$(grep ^DB_CPUSET= .env | cut -d= -f2 | awk -F- '{print $2 - $1 + 1}')
    log "seed: history $visit_days days, answers $answer_days days until $until, $parts sessions"
    for t in answer photo rpt.fact_answer rpt.fact_photo; do
      sql -c "SELECT sfa_create_month_partitions('$t', '$first', $months)" >/dev/null
    done
    # The superuser: foreign keys of the bulk rows are not checked (history.sql, header).
    for part in $(seq 0 $((parts - 1))); do
      compose exec -T postgres psql -U postgres -d sfa -v ON_ERROR_STOP=1 \
        -v project="$(project project_id)" -v until="$until" -v visit_days="$visit_days" \
        -v answer_days="$answer_days" -v part="$part" -v parts="$parts" \
        -f /loadtest/history.sql >"results/history-$part.txt" 2>&1 &
    done
    failed=0
    for job in $(jobs -p); do wait "$job" || failed=1; done
    cat results/history-*.txt | grep -E 'NOTICE|ERROR' | sort || true
    [ "$failed" = 0 ] || { echo "history failed" >&2; exit 1; }
    log "seed: vacuum analyze"
    sql -c "VACUUM (ANALYZE)" >/dev/null
    log "seed: done"
    "$0" sizes
    ;;
  size)
    size_env "$2" "$3"
    log "size: postgres $2 vCPU / $3 GB"
    compose up -d --wait --force-recreate postgres
    compose restart api worker
    wait_healthy
    ;;
  reports)
    label=$2 duration=${3:-5m} admins=${4:-10}
    run_k6() {
      compose run --rm k6 run --quiet -e API=http://api:3000 -e PROJECT="$(project project_id)" \
        -e EMAIL="$(project project_admin)" -e PROMO_DATE="$(project history_until)" \
        -e PASSWORD="$(grep "^$(project project_admin)," data/credentials.csv | cut -d, -f2)" "$@" \
        /scripts/reports.js
    }
    log "reports $label: warm-up"
    run_k6 -e DURATION=1m -e ADMINS="$admins" >/dev/null 2>&1 || true
    log "reports $label: $duration, $admins admins"
    status=0
    run_k6 -e DURATION="$duration" -e ADMINS="$admins" \
      --summary-export "/results/reports-$label.json" 2>&1 | tee "results/reports-$label.txt" || status=$?
    k6_status "$status"
    log "reports $label: done"
    ;;
  peak)
    warmup=${2:-10} peak=${3:-60}
    log "peak: $warmup min of sign-ins, $peak min of sends"
    echo "at,events,oldest_seconds" >results/outbox.csv
    (
      while :; do
        echo "$(date -u +%FT%TZ),$(sql -F, -c "SELECT count(*), coalesce(extract(epoch FROM now() - min(created_at))::int, 0) FROM rpt_outbox")" \
          >>results/outbox.csv
        sleep 15
      done
    ) &
    sampler=$!
    status=0
    compose run --rm k6 run --quiet -e API=http://api:3000 -e PROJECT="$(project project_id)" \
      -e DATA=/data -e WARMUP_MIN="$warmup" -e PEAK_MIN="$peak" \
      --summary-export /results/peak.json /scripts/peak.js 2>&1 | tee results/peak.txt || status=$?
    [ "$status" = 0 ] || [ "$status" = 99 ] || kill "$sampler" || true
    k6_status "$status"
    # Let the worker finish what is queued, then measure.
    for _ in $(seq 1 40); do
      [ "$(sql -c "SELECT count(*) FROM rpt_outbox")" = 0 ] && break
      sleep 15
    done
    kill "$sampler" || true
    sql -c "
      SELECT count(*) AS visits,
             round(percentile_cont(0.5) WITHIN GROUP (ORDER BY d)::numeric, 1) AS p50_s,
             round(percentile_cont(0.95) WITHIN GROUP (ORDER BY d)::numeric, 1) AS p95_s,
             round(max(d)::numeric, 1) AS max_s,
             count(*) FILTER (WHERE d > 60) AS over_1_min
        FROM (SELECT extract(epoch FROM fv.refreshed_at - v.received_at) AS d
                FROM visit v JOIN rpt.fact_visit fv ON fv.visit_id = v.id
               WHERE v.project_id = '$(project project_id)' AND v.local_date = '$(project peak_day)') x" \
      -F ' | ' | tee results/peak-lag.txt
    sql -c "SELECT count(*) FROM visit WHERE project_id = '$(project project_id)' AND local_date = '$(project peak_day)'" \
      | sed 's/^/accepted visits: /' | tee -a results/peak-lag.txt
    log "peak: done"
    ;;
  sizes)
    sql -F ' | ' -c "SELECT 'database', pg_size_pretty(pg_database_size('sfa'))" | tee results/db-size.txt
    sql -F ' | ' -c "
      SELECT coalesce(i.inhparent::regclass::text, c.oid::regclass::text) AS table_name,
             sum(c.reltuples)::bigint AS rows,
             pg_size_pretty(sum(pg_total_relation_size(c.oid))) AS total
        FROM pg_class c
        LEFT JOIN pg_inherits i ON i.inhrelid = c.oid
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind = 'r' AND n.nspname IN ('public', 'rpt')
       GROUP BY 1 ORDER BY sum(pg_total_relation_size(c.oid)) DESC LIMIT 15" | tee -a results/db-size.txt
    ;;
  *)
    sed -n '2,12p' "$0" >&2
    exit 2
    ;;
esac
