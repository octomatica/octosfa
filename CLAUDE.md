# OctoSFA — правила для агентов

## Что это

- Мультитенантная SaaS для мерчандайзинга: клиенты (тенанты) → проекты → полевые сотрудники.
- Визиты в точки собираются из конфигурации (JSON), а не из кода.
- Мобильное приложение работает офлайн весь день и синхронизируется через outbox.
- Клиенты видят только свои данные: проверки в коде плюс RLS в PostgreSQL.
- Отчётность строится по витринам, которые пишет воркер.

Источник правды — `docs/`. Начинай с [docs/README.md](docs/README.md):
[RFC-0 доменная модель](docs/rfc/0000-domain-model.md) ·
[RFC-1 офлайн-синхронизация](docs/rfc/0001-offline-sync.md) ·
[RFC-2 конфигурация визита](docs/rfc/0002-visit-config.md) ·
[RFC-3 архитектура и процесс](docs/rfc/0003-architecture-and-process.md) ·
[RFC-4 UX](docs/rfc/0004-ux.md) ·
[RFC-5 отчётность](docs/rfc/0005-reporting.md) ·
[план MVP](docs/mvp-plan.md).

## Карта монорепо

```
CLAUDE.md                  этот файл
.claude/agents/            planner, implementer, reviewer
docs/rfc/                  RFC — источник решений
docs/adr/                  записи об изменённых решениях
docs/scenarios/            приёмочные сценарии по срезам
docs/runbooks/             runbooks staging и production: алерты Sentry, сбои, секреты, ключ подписи (ADR-0092), запросы GDPR (ADR-0091), восстановление бэкапа (ADR-0144)
docs/help/                 справка и FAQ админки (Markdown в бандле админки, ADR-0084)
docs/gdpr/                 реестр обработки и субобработчики для DPA (ADR-0091)
contracts/                 JSON Schema, OpenAPI, общие фикстуры (TS и Dart)
demo/                      демо-набор: точки (CSV, XLSX) и шаблон визита для staging и тестов
packages/config/           @sfa/config: Zod-схемы, вычислитель условий, валидатор ответов
packages/db/               @sfa/db: Drizzle-схема, миграции, RLS-политики
packages/api-client/       @sfa/api-client: сгенерированный TS-клиент для админки
packages/help/             @sfa/help: статьи справки (frontmatter, роли, маршруты админки) для админки и ИИ-помощника API
apps/api/                  @sfa/api: Fastify, модульный монолит
apps/worker/               @sfa/worker: витрины из rpt_outbox, превью фото и выгрузки (BullMQ), сроки хранения, алерты
apps/admin/                @sfa/admin: React-админка и отчёты
apps/mobile/               Flutter-приложение (pub, не pnpm)
apps/mobile/packages/sfa_config/   Dart-аналог @sfa/config
apps/mobile/packages/embed_host/   хост-заглушка: OctoSFA как пакет sfa, ресурсы при SFA_EMBEDDED=true (ADR-0145)
infra/                     docker compose для локальной работы, деплой staging (infra/staging/, скрипты общие с production)
infra/production/          production пилота: инструкция владельца, бэкап базы (ADR-0144)
assets/brand/              иконка продукта: исходный SVG, производные — pnpm brand
```

**Зависимости:** `apps/*` зависят от `packages/*`, но не друг от друга. Модули внутри `apps/api` общаются через публичные сервисы друг друга, а не через чужие таблицы. В каждом каталоге с кодом есть свой `CLAUDE.md` — прочитай его перед работой там.

## Команды

TypeScript-часть (Node 24 LTS, см. `.nvmrc`; pnpm через corepack):

```sh
corepack enable
pnpm install
pnpm build          # turbo run build во всех пакетах
pnpm lint           # Biome (форматирование + линтер) во всех пакетах
pnpm typecheck      # tsc --noEmit, strict
pnpm test           # Vitest + покрытие
pnpm format         # применить форматирование (Biome)
pnpm lint:root      # Biome по корневым конфигам, scripts/ и .claude/
pnpm test:scripts   # тесты CI-скриптов (scripts/*.test.mjs)
pnpm turbo run lint typecheck test --affected   # только затронутые пакеты (как в CI)
pnpm turbo run test --filter=@sfa/config        # один пакет
pnpm --filter @sfa/admin e2e   # Playwright e2e админки против API, воркера и Postgres в контейнерах (нужен Docker)
pnpm --filter @sfa/api openapi && pnpm --filter @sfa/api-client generate   # контракты OpenAPI и TS-клиент после правки маршрутов
scripts/ci/openapi-compat.sh main               # совместимость mobile.yaml с main (нужен oasdiff: brew install oasdiff)
```

Общие конфиги: `biome.json` и `tsconfig.base.json` в корне, пакеты на них ссылаются. Новый TS-пакет получает скрипты `lint`/`format`/`typecheck`/`test`, `tsconfig.json` (extends базового) и `vitest.config.ts` с генерацией lcov; порог покрытия считает CI по строкам изменений, а не по пакету.

Dart (из `apps/mobile` и `apps/mobile/packages/sfa_config`): `fvm dart format --set-exit-if-changed .`, `fvm flutter analyze` (в `sfa_config` — `fvm dart analyze`), `fvm flutter test --coverage` (в `sfa_config` — `fvm dart test --coverage-path=coverage/lcov.info`).

## CI и хуки

- `.github/workflows/ci.yml`: на каждый PR и push в `main`. Jobs: `ts` и `dart` (запускаются по фильтрам путей, `scripts/ci/changed-paths.sh`; на машине владельца (Manjaro), если задана переменная `CI_RUNNER`, [infra/CLAUDE.md](infra/CLAUDE.md#раннеры-ts-и-dart)), `e2e` (Playwright админки против образа API и воркера витрин, по изменениям админки, API, воркера, БД и контрактов), `mobile-it` (интеграционные тесты мобилки на Android-эмуляторе против образа API, по изменениям мобилки, API и БД; на машине владельца (Mac или Manjaro), если задана переменная `MOBILE_IT_RUNNER`; офлайн-машина — облако, ADR-0037, [infra/CLAUDE.md](infra/CLAUDE.md#раннер-mobile-it); не входит в `CI result`, на `main` красный `mobile-it` держит деплой, ADR-0110), `mobile-flows` (Maestro-flows мобилки на том же эмуляторе и стенде, пилот ADR-0071; в PR — по изменениям мобилки, в `main` — вместе с `mobile-it`; идёт после зелёных `mobile-it` и `CI result` своего прогона; не входит в `CI result`), `mobile-release` (actionlint всех workflow, shellcheck `apps/mobile/tool/`, `CHANGELOG.md` мобилки против `pubspec.yaml`, по изменениям workflow, `apps/mobile/tool/`, `pubspec.yaml`, `CHANGELOG.md` мобилки и `scripts/release/`; release-APK в CI не собирается, ADR-0095), `staging` (скрипты деплоя staging и production и бэкап базы против Docker раннера, по изменениям `infra/staging`, `infra/production`, workflow деплоя и образов), `security` (gitleaks + `pnpm audit` + osv-scanner, всегда), итог — `CI result`. Джоб `changes` ещё предупреждает (не падает), если PR меняет `apps/mobile/lib/` без строки в `apps/mobile/CHANGELOG.md`. В branch protection требуется только `CI result`, обновлять PR из `main` перед слиянием не обязательно: сочетание PR проверяет CI на push в `main` (ADR-0088); пропущенный `ts`/`dart`/`e2e`/`mobile-release`/`staging` не мешает. Фильтры смотрят только на изменённые файлы, метки PR не учитываются; файлы `*.md` ни одного из этих джобов не запускают.
- Релиз мобилки тестерам — не в GitHub: владелец запускает `apps/mobile/tool/release.sh` со своей машины (App Distribution, TestFlight, тег `mobile/vX.Y.Z`, GitHub Release; [ADR-0095](docs/adr/0095-local-mobile-release.md), [apps/mobile/CLAUDE.md](apps/mobile/CLAUDE.md#релиз)).
- `.github/workflows/deploy-staging.yml`: деплой staging после зелёного CI на push в `main` (Environment `staging`, [infra/CLAUDE.md](infra/CLAUDE.md#staging)).
- `.github/workflows/deploy-production.yml`: деплой production пилота только вручную, sha коммита `main` с зелёным CI, Environment `production` только из `main` (без ревьюера: платная функция); бэкап базы перед миграциями ([ADR-0144](docs/adr/0144-pilot-production.md), [infra/CLAUDE.md](infra/CLAUDE.md#production-пилота)). Шаги обоих деплоев — общий `deploy-server.yml` (`workflow_call`).
- Гейт 2 (в job `ts`): `scripts/ci/contracts-check.sh` — перегенерация OpenAPI и клиента без диффа; в job `dart` — `scripts/ci/mobile-codegen-check.sh` (Dart-клиент и `*.g.dart` мобилки); `scripts/ci/openapi-compat.sh` — ломающее изменение `mobile.yaml` против базового коммита = красный CI.
- Покрытие по строкам изменений: `scripts/ci/coverage-gate.sh` (`packages/config` и `sfa_config` ≥ 95 %, остальное ≥ 80 %); сгенерированный Dart-код (`*.g.dart`, файлы с заголовком генератора `GENERATED CODE - DO NOT MODIFY BY HAND`) не считается. Новый пакет добавляется в список в этом скрипте.
- Хуки Claude Code (`.claude/settings.json`, `.claude/hooks/`): после правки файла — форматирование и проверка типов/`analyze` в его пакете; перед `git commit` (в т.ч. `git add … && git commit`, `commit -a`, `commit <пути>`) — линтер и тесты пакетов, чьи файлы попадут в коммит. Нет `fvm`/`corepack` — предупреждение, не блок (жёсткий гейт — CI). Красный хук надо чинить, а не обходить.

Локальное окружение (Docker: Postgres, Valkey, MinIO), подробности — `infra/CLAUDE.md`:

```sh
pnpm infra:up       # поднять (создаёт .env из .env.example, ждёт health-check, создаёт бакет фото)
pnpm infra:down     # остановить, данные сохраняются
pnpm infra:smoke    # проверка окружения в изолированном проекте
pnpm --filter @sfa/db db:migrate   # миграции + пароли ролей sfa_app/sfa_platform (env из .env)
```

Мобилка: Flutter через [fvm](https://fvm.app), версия закреплена в `apps/mobile/.fvmrc`. Всегда `fvm flutter` / `fvm dart`, не глобальный `flutter`:

```sh
cd apps/mobile && fvm install && fvm flutter pub get && fvm flutter analyze && fvm flutter test
cd apps/mobile/packages/sfa_config && fvm dart pub get && fvm dart analyze && fvm dart test
apps/mobile/maestro/run.sh   # Maestro-flows (ADR-0071): стенд integration_test/stack.sh и эмулятор уже подняты; Maestro CLI и Java 17+
```

## Правила

- **RFC — источник правды.** Не додумывай продуктовые требования и не обходи RFC в коде. Если RFC неверен, неполон или противоречит задаче — см. «Кто принимает решения» и «Противоречие с RFC».
- **Контракты только через генерацию.** Модели из JSON Schema и OpenAPI генерируются (TS и Dart) и коммитятся; ручные модели, дублирующие контракт, запрещены. Сгенерированный код не правится руками.
- **Каждый PR с тестами.** Поведение без теста не считается сделанным.
- **Никаких новых зависимостей без обоснования в PR**: зачем, почему не хватает существующих, лицензия.
- Одна задача — одна ветка — один PR. Чужие модули не трогаешь, если задача этого явно не требует.
- Персональные данные и токены не попадают в логи; секреты — только в GitHub Secrets и менеджере секретов окружения, никогда в репозитории.

## Заголовок PR

Один формат для всех PR: `[<задача>] <Область>: <что сделано>`.

- `<задача>` — номер задачи среза (`4.10`); PR вне задач среза — короткий тег: `CI`, `Docs`, `Fix`, `Infra`.
- `<Область>` — одна главная: `API`, `Админка`, `Мобилка`, `БД`, `Синхронизация`, `CI`, `Docs`.
- `<что сделано>` — коротко, со строчной буквы, без номеров ADR и issue, без тире и перечислений через тире. Ссылки на ADR и issue — в описании PR.

Примеры: `[4.10] Мобилка: задачи в визите исполнителя`, `[4.9] Админка: список задач, постановка и результат`, `[CI] CI: таймаут ts-джоба`.

## Кто принимает решения

[ADR-0035](docs/adr/0035-decision-authority.md), владелец (Aleh) — продакт/проджект-менеджер с техническим бэкграундом.

- **Технические решения принимаешь сам**: на основе знаний, опыта и исследований (документация, исходники, сравнение вариантов), не переспрашивая владельца. Записываешь в ADR со статусом «утверждён» в том же PR и сообщаешь одной строкой: что решил и почему.
- **К владельцу идут только:** объём и приоритеты, продуктовые вопросы, интерфейс (UX/UI — обсуждать можно и нужно), необратимые шаги (удаление данных, production, сообщения вовне) и слияние `sensitive` PR. Такой ADR — со статусом «предложен», код по нему ждёт ответа.
- Не уверен, технический ли вопрос: если ответ меняет то, что видит или делает пользователь системы, объём или сроки, — к владельцу; иначе решаешь сам.

## Чувствительные изменения

PR получает метку `sensitive`, его сливает только владелец. Чувствительно всё, что меняет:

- миграции, удаляющие или меняющие существующие данные;
- права доступа, аутентификацию, RLS-политики;
- протокол синхронизации и outbox;
- контракты: схему конфигурации визита, мобильный OpenAPI;
- сроки хранения и удаление данных;
- инфраструктуру и секреты.

Для такого PR в описании — объяснение простым языком: что меняется, почему, чем рискуем, как откатить.

## Противоречие с RFC

Не обходи RFC в коде. Опиши противоречие в ADR (`docs/adr/NNNN-kebab-title.md`: контекст, решение, последствия). Вопрос технический — решаешь сам, ADR «утверждён» в том же PR, и продолжаешь. Вопрос продуктовый, интерфейсный или об объёме — ADR «предложен», остановись и дальше решает владелец.
