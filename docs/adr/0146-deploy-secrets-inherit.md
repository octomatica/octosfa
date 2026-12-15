# ADR-0146: Вызовы `deploy-server.yml` передают секреты через `secrets: inherit`

Статус: утверждён · 2026-12-15 · изменяет [ADR-0144](0144-pilot-production.md) п. 4 (как `deploy-server.yml` получает секреты); затрагивает [ADR-0006](0006-staging-secrets.md) (секреты в GitHub Environments)

## Контекст

ADR-0144 вынес шаги деплоя в переиспользуемый `deploy-server.yml` (`workflow_call`) и решил не передавать в него секреты: джоб с `environment:` должен был сам получить секреты Environment, а секрет репозитория с тем же именем не мог бы подставиться вместо отсутствующего.

На деле вызванный workflow без переданных секретов получает пустой контекст `secrets`, в том числе без секретов Environment. Переменные Environment (`vars.*`) при этом доступны. Последний удачный деплой staging был 2026-11-12. С 2026-11-27 все деплои останавливались на проверке имён: `not set in Environment staging: SSH_PRIVATE_KEY SSH_KNOWN_HOSTS SENTRY_DSN_API SENTRY_DSN_ADMIN B2_KEY_ID B2_APPLICATION_KEY`. Значения секретов в Environment `staging` были на месте. 2026-12-15 их перезаписали теми же значениями, но ошибка осталась.

## Решение

1. `deploy-staging.yml` и `deploy-production.yml` вызывают `deploy-server.yml` с `secrets: inherit`.
2. Если имя есть и в Environment, и в репозитории, побеждает секрет Environment. Остаётся риск, что секрет, заведённый только на уровне репозитория, подставится в деплой. Поэтому имена секретов деплоя (`infra/CLAUDE.md`, ADR-0144 п. 4) не заводятся секретами репозитория. На 2026-12-15 секреты репозитория такие: `FIREBASE_GOOGLE_SERVICES_JSON`, `FIREBASE_GOOGLE_SERVICE_INFO_PLIST`, `FIREBASE_OPTIONS_DART`, `RUNNER_STATUS_TOKEN`. С именами деплоя они не пересекаются.
3. Тест `scripts/ci/deploy-workflows.test.mjs` проверяет, что оба вызова передают `secrets: inherit`.

## Последствия

- Деплой staging снова работает. Production получит секреты своего Environment с первого деплоя.
- Если завести, например, `ANTHROPIC_API_KEY` секретом репозитория, он попадёт в production и включит помощник, хотя ADR-0144 его выключает. Защита — правило п. 2. Проверка в коде невозможна: из джоба не видно, откуда пришёл секрет.
- Откат: убрать `secrets: inherit`, и деплой снова остановится на проверке имён.
