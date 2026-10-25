# Субобработчики OctoSFA

Приложение к DPA с клиентом (RFC-0: клиент — контроллер, мы — обработчик; [ADR-0091](../adr/0091-gdpr-erasure-commands.md) п. 9). Список меняется только через PR. О новом субобработчике клиента предупреждаем заранее, срок — по DPA.

Состояние на 2026-10-23: MVP работает на staging, production и публикации в сторах нет ([ADR-0079](../adr/0079-slice-7-scope.md), [#271](https://github.com/champion-automatica/octosfa/issues/271), [#272](https://github.com/champion-automatica/octosfa/issues/272)). Для production список проверяется заново.

| Субобработчик | Что делает | Какие данные | Где обрабатывает |
| --- | --- | --- | --- |
| Vultr Holdings LLC | серверы API, воркера и админки; PostgreSQL и Valkey | все данные сервиса: учётные записи сотрудников (имя, email), точки, визиты с временем и координатами, ответы, задачи, журналы | Франкфурт, Германия (ЕС) |
| Backblaze, Inc. (B2) | хранилище файлов | фото визитов и задач, превью, выгрузки Excel и ZIP | регион EU Central, Амстердам, Нидерланды (ЕС) |
| Functional Software, Inc. (Sentry) | ошибки API, воркера, админки и мобилки | технические данные ошибки: стек, версия, id пользователя; имена, email, токены и тела запросов вырезает фильтр ([#38](https://github.com/champion-automatica/octosfa/issues/38)) | регион организации Sentry — **уточнить перед первыми данными клиента**; для ЕС нужна организация в регионе EU (Франкфурт) |
| Stadia Maps, Inc. | тайлы карты дня в мобилке ([ADR-0048](../adr/0048-mobile-day-map.md)) | IP телефона и область карты в запросе тайла; данные клиента не передаются | США; передача по SCC / DPF — по условиям Stadia Maps |
| Google LLC (Firebase App Distribution) | раздача тестовых Android-сборок | email тестеров (наши сотрудники и сотрудники клиента, которых он назвал); данные визитов не передаются | США / ЕС по условиям Google Cloud; передача по SCC / DPF |
| Google LLC (Firebase Cloud Messaging) | доставка push-уведомлений на Android и iOS (через Apple APNs) — после задачи [#42](https://github.com/champion-automatica/octosfa/issues/42), [ADR-0116](../adr/0116-push-notifications.md) | токен устройства; текст видимого уведомления: имя автора, начало сообщения или задачи, название точки (объём — решение владельца В2 [плана](../scenarios/push.md#q2)); данные визитов не передаются | США / ЕС по условиям Google Cloud; передача по SCC / DPF; Apple — при доставке на iPhone |
| Anthropic, PBC (Claude API) | ответы ИИ-помощника по справке админки — после задачи [#144](https://github.com/champion-automatica/octosfa/issues/144), [ADR-0122](../adr/0122-help-assistant.md) | текст вопроса и разговора, который пишет пользователь админки (может содержать личные данные, если он их вставит), его роли и текущий экран; данные визитов, точек и отчётов не передаются; Platform admin может выключить клиенту | США; передача по SCC / DPF; данные API не используются для обучения; срок хранения у провайдера — по его условиям, **проверить перед production** |
| Apple Inc. (TestFlight) | раздача тестовых iOS-сборок | email и Apple ID тестеров; данные визитов не передаются | США / ЕС по условиям Apple; передача по SCC / DPF |

Не субобработчики: GitHub (код и CI, данных клиента там нет — [В10](../scenarios/slice-7.md#q10): настоящих данных нет и на staging), Google Play и App Store (после MVP, [#272](https://github.com/champion-automatica/octosfa/issues/272)).
