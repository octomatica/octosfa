# Сбой воркера и пороги

Воркер (`apps/worker`) пишет витрины отчётов, превью фото, выгрузки, удаляет фото по сроку и раз в 5 минут проверяет пороги ([ADR-0092](../adr/0092-alerts-in-sentry.md)). Работает в контейнере `octosfa-staging-worker-1` из образа API. Команды ниже — после блока из [README](README.md) (`dc` — compose текущего релиза).

Что ломается, пока воркер стоит: отчёты и главная проекта не обновляются, превью и выгрузки не делаются, фото по сроку не удаляются. Приём визитов и работа телефонов **не** страдают: события копятся в `rpt_outbox` и обработаются после запуска.

## Воркер молчит

Письмо «Monitor `worker`: missed check-in».

1. `dc ps worker` — состояние контейнера.
2. `docker logs octosfa-staging-worker-1 --tail 200` — последняя строка `fatal` объясняет остановку:
   - `invalid configuration` с `problems` — неверная переменная в `.env` (имя без значения): поправить в Environment `staging` и перезапустить деплой (Actions → «Deploy staging» → Run workflow);
   - `failed to start` — порт health-check занят или нет базы: `dc ps postgres`;
   - нет `fatal`, контейнер `exited` — смотреть код выхода в `dc ps -a worker`; 137 — убит по памяти (лимит пользователя `deploy`, [staging/README](../../infra/staging/README.md)).
3. Запустить: `dc up -d --no-deps worker`, через минуту `dc ps worker` — `healthy`.
4. Не запускается на текущем релизе — откат: `bash releases/$REL/deploy.sh rollback` (предыдущий релиз), затем issue с логом (без `.env`).
5. После запуска первый check-in закрывает проблему в Sentry сам; накопленные события `rpt_outbox` обработаются за минуты.

## Цикл завис

Письмо «Monitor `worker`: failed check-in»: процесс жив, но цикл не подаёт признаков жизни или база не читается.

1. `docker logs octosfa-staging-worker-1 --since 30m | grep -E 'unhealthy|failed|lost'` — строка `alerts: worker unhealthy` называет `stale` (`marts`, `retention`, `push`) и `failed` (проектов не прочитано).
2. `failed` > 0 и `database connection lost` — база: `dc ps postgres`, `docker logs octosfa-staging-postgres-1 --tail 100`.
3. `stale: ["marts"]` — цикл витрин стоит: `curl` health изнутри — `docker exec octosfa-staging-worker-1 wget -qO- 127.0.0.1:3001/health`. Перезапуск: `dc restart worker`. Повторяется — issue с логами за час.
4. `stale: ["push"]` — раздача `push_outbox` молчит 10 минут: в логе `push: cannot queue push events` с `code` (Valkey или Postgres недоступны). Перезапуск безопасен: строки ждут в таблице час. `push: FCM refused the key` (Sentry `job=push.fcm_auth`) — неверный или удалённый ключ: [staging-secrets.md](staging-secrets.md). Счётчики отправки — строка `push: stats` раз в 5 минут.
5. `stale: ["retention"]` — сроки хранения не завершались 2,5 часа: в логе `retention: project failed` с `code`; при сетевых кодах (`EAI_AGAIN`, `ECONNRESET`, `AccessDenied`) — [b2-failure.md](b2-failure.md). Перезапуск безопасен: удаление повторяется с того же места.

## Пороги

Проект — в тегах письма (`project`). SQL — под суперпользователем базы staging, только чтение:

```sh
dc exec -T postgres psql -U postgres -d sfa -c "<запрос>"
```

### outbox_lag

Отчёты проекта отстают: старейшее событие `rpt_outbox` старше 5 минут.

1. Воркер жив? (выше). Если нет — запустить, отставание уйдёт само.
2. Событие застряло на ошибке:
   `SELECT kind, attempts, left(last_error, 200), created_at FROM rpt_outbox WHERE project_id = '<project>' ORDER BY id LIMIT 5;`
   `attempts` растёт — обработчик падает на событии; ошибка с тегом `job=marts.<kind>` в Sentry. Нужен фикс кода (issue). Событие не удалять: витрины потеряют данные.
3. Событий очень много (импорт, первичное наполнение) — подождать: порог вернётся сам.

### export_stuck

Выгрузка в `running` больше 15 минут.

1. `SELECT id, kind, done_count, total_count, attempts, started_at, updated_at FROM report_export WHERE project_id = '<project>' AND status = 'running';`
2. `updated_at` свежий — выгрузка идёт (большой ZIP), подождать.
3. `updated_at` старше 15 минут — процесс выгрузки умер; диспетчер сам перезапустит её (до 3 запусков, затем `failed`). Не перезапускается — нет Valkey: `dc ps valkey`, в логе воркера `REDIS_URL … not set` или ошибки подключения.

### photo_pending

Фото пришли с визитом, но файл не загружен больше суток.

1. Сколько и у кого:
   `SELECT v.user_id, count(*) FROM photo p JOIN visit v ON v.id = p.visit_id WHERE p.project_id = '<project>' AND p.upload_status = 'pending' AND p.removed_at IS NULL AND p.created_at < now() - interval '1 day' GROUP BY 1;`
2. Один сотрудник — его телефон давно не в сети или не открывал приложение (главная проекта, «без синхронизации»): связаться с ним.
3. Многие сразу — загрузка в B2 не работает: [b2-failure.md](b2-failure.md); в Sentry API — ошибки маршрутов `/photos/…`.

### rejected_share

Больше 5 % загрузок визитов за сутки отклонены (при ≥ 20 загрузках).

1. Причины:
   `SELECT code, status_code, count(DISTINCT visit_id) FROM visit_rejection WHERE project_id = '<project>' AND received_at > now() - interval '1 day' GROUP BY 1, 2 ORDER BY 3 DESC;`
2. `invalid_answers` — ответы не проходят проверку сервера: обычно опубликована конфигурация визита, несовместимая со старой версией приложения; проверить последнюю публикацию и версии приложений (Admin → App versions).
3. `unknown_outlet`, `unknown_product`, `unknown_task` — справочники проекта изменились у работающих телефонов; `conflict` — правка визита с другого устройства; `edit_window_closed` — правка после окна редактирования; `user_deactivated` — сотрудника отключили, а телефон ещё отправляет.
4. `bad_request` — ошибка клиента: issue с кодом и версией приложения.
