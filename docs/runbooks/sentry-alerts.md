# Оповещения Sentry: настройка и что значит письмо

[ADR-0092](../adr/0092-alerts-in-sentry.md). Код сам шлёт в Sentry ошибки, предупреждения порогов и пульс воркера. Проверку доступности и правила писем ставит владелец, один раз на окружение. План — бесплатный Developer (один монитор cron, одна проверка доступности).

## Настройка (один раз)

Всё — в проекте **API** в Sentry (туда пишут и API, и воркер, тег `service=worker`), кроме п. 4.

1. **Пульс воркера.** Ничего создавать не нужно: после выкатки 7.1 воркер сам создаёт монитор `worker` (Insights → Crons, раздел может называться Monitors). Откройте его → Edit: в «Notify» выберите себя, окружение `staging`. Проверьте, что расписание «every 5 minutes», margin 3, и что последний check-in — зелёный.
2. **Проверка доступности API.** Insights → Uptime (или Alerts → Create Alert → Uptime Monitor) → Add Monitor:
   - URL `https://api.staging.sfa.octomatica.io/health`, метод GET, интервал 1 минута, таймаут 5–10 секунд;
   - окружение `staging`, проект API, имя «API staging /health»;
   - число неудачных проверок до падения (failure tolerance / downtime threshold) — **2**; восстановление — 1;
   - Notify — вы.
   - **С пилота (дополнение ADR-0144 от 2026-12-01)** единственная проверка бесплатного плана смотрит на production: отредактируйте монитор, URL `https://api.sfa.octomatica.io/health`, окружение `production`, имя «API production /health» (шаг 6.3 [infra/production/README.md](../../infra/production/README.md)). Staging остаётся без проверки доступности; в таблице ниже «staging» в имени письма читается как «production», команды — в каталоге `~/octosfa-production`.
3. **Правило «новая проблема»** — Alerts → Create Alert → Issues:
   - окружение `staging`;
   - When: «A new issue is created» **или** «The issue changes state from resolved to unresolved»;
   - If: «The event's tags match `alert` **is not set**»;
   - Then: «Send a notification to Member» → вы (email);
   - Action interval — 5 минут; имя «staging: new issue».
4. **То же правило в проекте админки** (без фильтра по `alert`).
5. **Правило «порог»** — в проекте API, Alerts → Create Alert → Issues:
   - окружение `staging`;
   - When: «A new event is captured» (или «The issue is seen more than 0 times in 1 minute»);
   - If: «The event's tags match `alert` equals `threshold`»;
   - Then: email вам; Action interval — 60 минут; имя «staging: threshold».
6. **Проверка** (сценарий S7-2, при приёмке):
   - остановить воркер (`dc stop worker`, см. [README](README.md)) → письмо о пропущенном check-in монитора `worker` не позже чем через 10 минут → `dc start worker` → монитор снова зелёный;
   - остановить API (`dc stop api`) → письмо «API staging /health down» не позже чем через 3 минуты → `dc start api`;
   - Platform admin в админке → любой 5xx (или ждать первого настоящего) → событие в Sentry с тегами `tenant`, `project`, без email и ФИО.

Production (с 2026-12-21) — не в Sentry, а в octo-errors: шаги выше к нему не применяются, оповещения настраивает владелец octo-errors ([дополнение ADR-0144](../adr/0144-pilot-production.md#дополнение-2026-12-21-ошибки-production--octo-errors), [README production](../../infra/production/README.md), шаг 6). Пульса воркера и проверки доступности production там пока нет.

## Что значит письмо

| Письмо | Что случилось | Что делать |
| --- | --- | --- |
| Monitor `worker`: missed check-in | воркер не отправил пульс 8 минут: остановлен, упал или завис весь процесс | [worker-failure.md](worker-failure.md#воркер-молчит) |
| Monitor `worker`: failed check-in | воркер жив, но цикл завис или база не читается; в логе — `alerts: worker unhealthy` с именем цикла | [worker-failure.md](worker-failure.md#цикл-завис) |
| Uptime: API staging /health down | две проверки подряд без 200: API лежит, nginx или сертификат, или API не видит Postgres (503) | `dc ps`, `docker logs octosfa-staging-api-1 --tail 100`; при `database unavailable` — `dc ps postgres`; деплой с отказом — [infra/CLAUDE.md](../../infra/CLAUDE.md#staging) |
| `threshold outbox_lag: N > 5` | отчёты проекта отстают на N минут | [worker-failure.md](worker-failure.md#outbox_lag) |
| `threshold export_stuck: N > 0` | N выгрузок висят больше 15 минут | [worker-failure.md](worker-failure.md#export_stuck) |
| `threshold photo_pending: N > 0` | N фото пришли с визитами, но не загружены больше суток | [worker-failure.md](worker-failure.md#photo_pending), [b2-failure.md](b2-failure.md) |
| `threshold rejected_share: N > 5` | N % загрузок визитов за сутки отклонены | [worker-failure.md](worker-failure.md#rejected_share) |
| Новая ошибка (`job=…` или маршрут) | ошибка кода; тег `job` — фоновая задача (`plan.expand`, `retention`, `marts.*`, `thumbs`, `exports`) | разобрать по стеку, завести issue |

Проект письма — в тегах `tenant` и `project` (идентификаторы). Порог повторяется раз в 6 часов, пока не вернётся в норму.
