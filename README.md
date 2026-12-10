<p align="center"><img src="assets/brand/octosfa-rounded.svg" width="120" alt="Иконка OctoSFA: осьминог с меткой на карте"></p>

<h1 align="center">OctoSFA</h1>

<p align="center">Мультитенантная SaaS для мерчандайзинга: конфигурируемые визиты, офлайн-приложение для полевых сотрудников, отчётность для клиентов.</p>

Документация и решения — в [`docs/`](docs/), начинать с [docs/README.md](docs/README.md). Правила для агентов — [CLAUDE.md](CLAUDE.md); подробности по каждой части — в `CLAUDE.md` её каталога.

## Что нужно установить

- Node 24 LTS (версия в [`.nvmrc`](.nvmrc)) и pnpm через corepack: `corepack enable`.
- Docker — локальные Postgres, Valkey и MinIO, тесты API.
- Для мобилки: [fvm](https://fvm.app) (версия Flutter закреплена в `apps/mobile/.fvmrc`), Android Studio с Android SDK; для iOS — Mac с Xcode.

## Быстрый старт: API и админка локально

Из корня репозитория:

```sh
pnpm install
pnpm infra:up                          # Postgres, Valkey, MinIO; создаёт .env из .env.example
pnpm --filter @sfa/db db:migrate       # миграции и пароли ролей
pnpm --filter @sfa/api auth:create-platform-admin   # Platform admin из PLATFORM_ADMIN_* в .env
pnpm --filter @sfa/api start           # API на http://localhost:3000 (проверка: curl localhost:3000/health)
pnpm --filter @sfa/admin dev           # в другом терминале: админка на http://localhost:5173
```

Вход в админку — email и пароль из `PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD` в `.env`. Остановить окружение — `pnpm infra:down` (данные сохраняются). Подробнее: [infra/CLAUDE.md](infra/CLAUDE.md), [apps/api/CLAUDE.md](apps/api/CLAUDE.md) (служебные команды, например добавить пользователя в проект), [apps/admin/CLAUDE.md](apps/admin/CLAUDE.md).

Воркер (`apps/worker`) пока каркас без запускаемых задач.

## Мобильное приложение

Из `apps/mobile`:

```sh
fvm install && fvm flutter pub get
fvm flutter run --dart-define-from-file=config/local.json   # против локального API
# Android-эмулятор или телефон по USB: adb reverse tcp:3000 tcp:3000
```

**Тестовая сборка staging** («SFA Staging», `io.octomatica.sfa.staging`, ходит в `api.staging.sfa.octomatica.io`, ставится рядом с обычной). До среза 7 собирается локально ([ADR-0013](docs/adr/0013-manual-test-builds.md)):

```sh
read -rs SFA_SENTRY_DSN && export SFA_SENTRY_DSN   # DSN мобилки в Sentry, не в репозитории
tool/staging.sh run --release -d <device>  # собрать, поставить и запустить на телефоне (Android или iPhone)
tool/staging.sh build apk                  # только APK для Android
```

Подробнее, включая подпись iOS и интеграционные тесты: [apps/mobile/CLAUDE.md](apps/mobile/CLAUDE.md).

## Проверки

```sh
pnpm lint && pnpm typecheck && pnpm test   # TypeScript-часть (тестам API нужен Docker)
pnpm --filter @sfa/admin e2e               # e2e админки (Playwright, Docker)
```

Мобилка — из `apps/mobile`: `fvm dart format --set-exit-if-changed . && fvm flutter analyze && fvm flutter test`. Что и когда запускает CI — [CLAUDE.md § CI и хуки](CLAUDE.md#ci-и-хуки).

## Staging

Админка `https://staging.sfa.octomatica.io`, API `https://api.staging.sfa.octomatica.io`. Деплоится автоматически после зелёного CI на `main` ([infra/CLAUDE.md](infra/CLAUDE.md#staging)).
