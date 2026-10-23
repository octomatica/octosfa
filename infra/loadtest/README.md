# Нагрузочный тест (задача 7.14)

Решение — [ADR-0093](../../docs/adr/0093-load-test-stand.md); цели — RFC-5 §«Предагрегаты и цели по скорости», объёмы — RFC-0 §«Масштаб»; план — [slice-7.md](../../docs/scenarios/slice-7.md#714-нагрузочный-тест), [Г5](../../docs/scenarios/slice-7.md#g5).

## Запуск (владелец)

1. Один раз: GitHub → Settings → Environments → **New environment** `loadtest`; **Required reviewers** — владелец; секрет `VULTR_API_KEY` — API-ключ Vultr (Account → API; лучше отдельный ключ только для теста, доступ с любого IP или с адресов GitHub Actions).
2. Actions → **Load test** → **Run workflow** (ветка `main`). Параметры по умолчанию — объёмы RFC-0: 1000 сотрудников, 92 дня ответов, Postgres 4 vCPU / 16 ГБ и 2 vCPU / 8 ГБ, пик 60 минут.
3. Подтвердить запуск (Review deployments → `loadtest`). С этого момента идёт оплата сервера (~$0,36 в час, прогон ~4–5 часов).
4. Результат — артефакт `loadtest-results` на странице прогона. Сервер удаляется в конце сам, и при ошибке тоже. Если прогон убит лимитом GitHub (6 часов), запустить workflow с `action: cleanup`.

## Что внутри

| Файл | Что |
| --- | --- |
| `vultr.sh` | создание сервера (план с 8 vCPU / 32 ГБ во Франкфурте, Ubuntu 24.04, SSH-ключ прогона) и удаление по метке |
| `compose.yaml` | стенд: Postgres (ядра и память размера, который меряем), Valkey, MinIO, API, воркер, k6 |
| `run.sh` | шаги на сервере: `up`, `seed`, `size`, `reports`, `peak`, `sizes` |
| `history.sql` | история проекта: план, визиты, фото и ответы в рабочие таблицы и витрины тех же месяцев |
| `k6/reports.js` | отчёты: стандартные за прошлый месяц, «Ответы» 30 дней по сети, первая страница фотоотчёта |
| `k6/peak.js` | вечерний пик: 1000 телефонов отправляют по ~10 визитов в течение часа |

Проект строит `apps/api/scripts/loadtest-setup.ts` через admin API; он же собирает визиты пика (инструмент демо-визитов, ADR-0077) в `data/visits.ndjson`. `data/` (пароли тестовых учёток одноразовой базы) и `results/` не коммитятся.

## Результаты (`results/`)

| Файл | Что |
| --- | --- |
| `reports-<vCPU>x<ГБ>.txt`, `.json` | сводка k6 по каждой цели: p95 по тегу `target` (`standard_month`, `answers_30d`, `photos_page`), доля ответов 200 |
| `peak.txt`, `peak.json` | сводка k6 пика: время приёма визита (`target:visit_put`), pull |
| `peak-lag.txt` | задержка «визит в отчётах»: p50, p95, max, сколько дольше минуты |
| `outbox.csv` | очередь `rpt_outbox` во время пика каждые 15 с: событий и возраст самого старого |
| `db-size.txt` | размер базы и крупнейших таблиц |
| `timings.txt`, `setup.txt`, `history-*.txt` | время шагов и их вывод |

## Локально

Стенд работает на любом Docker-хосте с 4+ ядрами (без Vultr): образ `octosfa-api:loadtest` (`docker build -f apps/api/Dockerfile -t octosfa-api:loadtest .`), ядра служб — переменными `API_CPUSET`, `WORKER_CPUSET`, `AUX_CPUSET`, `SETUP_CPUSET`, `K6_CPUSET`:

```sh
cd infra/loadtest
export API_CPUSET=2-3 WORKER_CPUSET=2 AUX_CPUSET=2-3 SETUP_CPUSET=2-3 K6_CPUSET=3
./run.sh up 2 4 && ./run.sh seed 50 120 30 && ./run.sh reports small 1m 3 && ./run.sh peak 1 5
docker compose -p octosfa-loadtest --env-file .env -f compose.yaml down -v   # API_IMAGE=octosfa-api:loadtest
```
