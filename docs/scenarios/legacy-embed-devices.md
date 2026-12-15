# Встроенный OctoSFA: приёмка на устройствах (E.9)

План — [legacy-embed.md](legacy-embed.md#e9-приёмка-устройства-регресс-брендов-тестовая-раздача), решения — [ADR-0145](../adr/0145-legacy-embed.md), production — [ADR-0144](../adr/0144-pilot-production.md). Регресс шести брендов легаси — чек-лист в field1.pro: `docs/octosfa-acceptance.md`.

Заполняет владелец (или агент по его записям): ✅ прошло, ❌ нет (ссылка на issue), — не проверялось. Сборка — объединённое приложение `ly.automatica.octosfa` из TestFlight или Firebase App Distribution, OctoSFA против production пилота.

## Готовность (до проверок)

| Шаг владельца ([legacy-embed.md](legacy-embed.md#что-нужно-от-владельца)) | Статус | Примечание |
|---|---|---|
| Секреты Environment `staging` и `production` в octomatica/octosfa после переезда репозитория (деплой staging красный с 2026-12-12) | ✅ | 2026-12-15. Значения staging на месте (перезаписаны прежними из `.env` сервера, ключа деплоя и known_hosts); деплой падал с 2026-11-27 из-за вызова `deploy-server.yml` без `secrets: inherit` ([#475](https://github.com/octomatica/octosfa/pull/475), ADR-0146), затем на Valkey после перезагрузки сервера ([#476](https://github.com/octomatica/octosfa/pull/476)). Секреты `production` заводятся в строке ниже (шаг 8 инструкции) |
| Production по [infra/production/README.md](../../infra/production/README.md), `/health` отвечает | | |
| 2. FCM: ключ сервисного аккаунта проекта легаси — `FCM_SERVICE_ACCOUNT_JSON` production; ключ APNs у iOS-приложения в Firebase легаси | | |
| 3. Sentry: проверка доступности на production; правило письма `system=octosfa` в проекте легаси; регион Sentry легаси — EU, строка в [субобработчиках](../gdpr/subprocessors.md) | | |
| 4. Stadia: ключ production разрешает `ly.automatica.octosfa` | | |
| 6. BowlWow в production: клиент, проект, шаблон визита, точки, сотрудники | | |
| Сборка: версия `1.15.0+316`, `fastlane` Android и iOS с `config/octosfa/production.json` и `SFA_STADIA_MAPS_API_KEY` | | |

## Устройства

| Телефон | ОС | Сборка | Кто |
|---|---|---|---|
| iPhone … | iOS … | TestFlight 1.15.0 (316) | владелец |
| Xiaomi Poco X6 | HyperOS … (Android …) | App Distribution 1.15.0 (316) | владелец |
| … | | | сотрудник BowlWow |

## Проверки на устройствах

| Проверка | iPhone | Poco X6 | Примечание |
|---|---|---|---|
| SQLCipher рядом с `sqflite`: OctoSFA входит, визит сохраняется и переживает перезапуск; легаси работает с фото и маршрутом (на iOS — в сборке TestFlight) | | | |
| Фон: неотправленный визит уходит при свёрнутом и убитом приложении (WorkManager; iOS BGTask — по решению ОС), `background_tasks.json` в `<support>/sfa` с `ly.automatica.octosfa.*` | | | закрывает часть #96, #191 |
| Push OctoSFA: задача и сообщение чата приходят и открывают экран; тихий `sync` подтягивает план | | | |
| Push легаси при входе в легаси: приходят и открывают свой экран; push OctoSFA не видны | | | |
| Карта дня: тайлы Stadia грузятся (ключ с `ly.automatica.octosfa`) | | | |
| Файл чата открывается в приложении телефона (канал `io.octomatica.sfa/files`, `sfa/chat_uploads/`) | | | только Android |
| Напоминание в конце дня приходит, после перезагрузки тоже | | | |

## Сценарии L-1–L-11

| Сценарий | iPhone | Android | Примечание |
|---|---|---|---|
| [L-1](legacy-embed.md#l-octosfa-login) вход с «@», `X-App-Version` = версия модуля | | | |
| [L-2](legacy-embed.md#l-legacy-login) вход без «@», OctoSFA не спрашивает разрешений | | | |
| [L-3](legacy-embed.md#l-unchanged) легаси без изменений, шесть брендов | | | чек-лист field1.pro |
| [L-4](legacy-embed.md#l-remember) система запоминается, в том числе без сети | | | |
| [L-5](legacy-embed.md#l-offline-day) офлайн-день по [slice-3](slice-3-offline-day.md#вручную-шаги) | | | |
| [L-6](legacy-embed.md#l-background) фон и push | | | |
| [L-7](legacy-embed.md#l-switch) выход, смена системы, истёкшая сессия, отзыв доступа | | | + выход из легаси без сети: push легаси не должны приходить в OctoSFA (ревью E.8) |
| [L-8](legacy-embed.md#l-upgrade) обновление поверх версии из стора с невыгруженными данными | | | на Android без облачного бэкапа (В4) |
| [L-9](legacy-embed.md#l-observability) Sentry: `system`, `sfa_version`, без персональных данных; `MIN_APP_VERSION` | | | |
| [L-10](legacy-embed.md#l-production) production: проверка доступности, бэкап, `send-test-push` | — | — | сервер |
| [L-11](legacy-embed.md#l-old-android) Android 9 и ниже: обновление не предлагается | — | | |

## Итог

Тестовая раздача (владелец, сотрудники BowlWow): дата, кто, замечания. Затем выкатка по [В5](legacy-embed.md#q5): Play — 20 % на 2 дня, затем все; App Store — поэтапно.

| Шаг | Дата | Результат |
|---|---|---|
| Тестовая раздача | | |
| Play 20 % | | |
| Play 100 %, App Store поэтапно | | |
