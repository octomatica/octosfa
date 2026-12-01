# Runbooks

Что делать, когда что-то сломалось на staging или на production пилота ([ADR-0144](../adr/0144-pilot-production.md), [infra/production/README.md](../../infra/production/README.md)). Пишутся для владельца: шаги по порядку, команды целиком, без значений секретов. На production те же команды идут с `octosfa-production` вместо `octosfa-staging` (каталог `~/octosfa-production`, контейнеры `octosfa-production-*`) и адресами `sfa.octomatica.io`, `api.sfa.octomatica.io`. Полный production — [#271](https://github.com/champion-automatica/octosfa/issues/271).

| Runbook | Когда открывать |
| --- | --- |
| [sentry-alerts.md](sentry-alerts.md) | один раз: настроить оповещения Sentry; и когда пришло письмо — что оно значит |
| [worker-failure.md](worker-failure.md) | письмо о мониторе `worker` или о пороге (`outbox_lag`, `export_stuck`, `photo_pending`, `rejected_share`) |
| [b2-failure.md](b2-failure.md) | фото не грузятся, превью и выгрузки падают, деплой пишет `photo storage: bucket … is not reachable` |
| [staging-secrets.md](staging-secrets.md) | сменить пароль, ключ или токен staging (плановая смена или утечка) |
| [connector-secret.md](connector-secret.md) | заказ не уходит вебхуком (`failed`, «secret cannot be decrypted»), смена ключа `CONNECTOR_SECRET_KEY`, утечка секрета вебхука проекта |
| [android-signing-key.md](android-signing-key.md) | где лежит ключ подписи Android, как сделать копию и восстановить |
| [gdpr-requests.md](gdpr-requests.md) | клиент просит удалить данные сотрудника или проекта (GDPR) |
| [db-restore.md](db-restore.md) | production: письмо о мониторе `db-backup`, ежемесячное проверочное восстановление бэкапа, база потеряна или испорчена |

Общее для всех команд на сервере (под `deploy`, из `~/octosfa-staging`):

```sh
export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock
cd ~/octosfa-staging
REL=$(cat current)
export API_IMAGE=octosfa-api:$REL ADMIN_IMAGE=octosfa-admin:$REL
dc() { docker compose -p octosfa-staging --env-file .env -f "releases/$REL/compose.yaml" "$@"; }
```

Не печатайте `.env` и `docker inspect` контейнеров: там значения секретов. Подробно об устройстве staging — [infra/CLAUDE.md](../../infra/CLAUDE.md#staging).

Решения: алерты — [ADR-0092](../adr/0092-alerts-in-sentry.md), секреты — [ADR-0006](../adr/0006-staging-secrets.md), релизы мобилки — [ADR-0069](../adr/0069-mobile-versioning-and-releases.md), запросы GDPR — [ADR-0091](../adr/0091-gdpr-erasure-commands.md), вебхук заказов — [ADR-0134](../adr/0134-order-connectors-webhook.md), production пилота и бэкапы — [ADR-0144](../adr/0144-pilot-production.md).
