# apps/mobile — Flutter-приложение

Офлайн-приложение полевых сотрудников ([RFC-1](../../docs/rfc/0001-offline-sync.md), UX — [RFC-4](../../docs/rfc/0004-ux.md)). Управляется pub, не pnpm.

**Статус:** каркас (0.8): вход, токены, зашифрованная локальная БД, экран «мой проект». Android и iOS, `io.octomatica.sfa`.

## Что внутри

| Путь | Что |
|---|---|
| `lib/main.dart`, `lib/app/` | Запуск: `AppDependencies.create` (БД, API-клиенты, `AuthRepository`) → `SfaApp` (тема, экран по состоянию сессии) |
| `lib/config/app_config.dart`, `config/*.json` | Адрес API из конфигурации сборки: `--dart-define-from-file=config/local.json` или `config/staging.json` |
| `lib/errors/error_reporting.dart` | Sentry (0.11): `ErrorReporting.run` (без `SENTRY_DSN` — выключен), окружение, версия приложения (SDK), тег `project` и `user.id` по сессии (`SfaApp`); `scrubEvent` вычищает email, токены, ФИО, имя устройства. Клиент мобилке не известен (контракт его не отдаёт) — тега `tenant` нет |
| `lib/api/generated/` | **Сгенерировано** из `contracts/openapi/mobile.yaml` (swagger_parser + retrofit + json_serializable). Руками не правится |
| `lib/api/http.dart` | dio без логирования тел (в них токены и персональные данные) |
| `lib/auth/` | `AuthRepository`: вход с регистрацией устройства, refresh с ротацией (один запрос за раз), `sessionExpired`; `AuthInterceptor`: access в заголовок, на 401 — refresh и один повтор |
| `lib/security/secure_store.dart` | Keychain / Android Keystore (`flutter_secure_storage`): refresh-токен, ключ БД, id установки (`device_id`). Access — только в памяти |
| `lib/data/db/` | drift + SQLCipher: таблицы `users`, `projects` (одна строка). Ключ — 256 бит из `SecureStore`; без SQLCipher БД не открывается |
| `lib/device/` | Сведения об устройстве для входа (модель, ОС, версия приложения) |
| `lib/session/`, `lib/features/` | BLoC сессии и входа; экраны входа и «мой проект» |
| `lib/ui/tokens/` | Токены стиля RFC-4: цвета (контраст текста ≥ 7:1 проверяет тест), шкалы, темы. Экраны используют только их |
| `integration_test/` | Интеграционные тесты на эмуляторе/устройстве против API в контейнере (`stack.sh`) |
| `tool/generate.sh` | Перегенерация клиента API и `*.g.dart` |

Flutter SDK закреплён через fvm в `.fvmrc`. Все команды — через `fvm flutter` / `fvm dart`; смена версии — `fvm use <версия>` отдельным PR.

## Стек

BLoC, drift + SQLCipher, dio; camera, geolocator, workmanager, flutter_secure_storage. Material 3 с собственными токенами, на iOS — адаптивные (`.adaptive`) элементы.

## Правила

- API-клиент и модели генерируются из `contracts/openapi/mobile.yaml`; ручных моделей API нет. Поменялся контракт или таблицы drift — `tool/generate.sh` и коммит результата (CI: `scripts/ci/mobile-codegen-check.sh`).
- Шифрование БД: `hooks.user_defines.sqlite3.source: sqlcipher` в `pubspec.yaml` — `package:sqlite3` собирает SQLCipher на всех платформах, включая хост `flutter test`. Не убирать: `AppDatabase.open` откажется открывать БД без SQLCipher.
- Токены и тела запросов не логируются. Access-токен не сохраняется на диск.
- `SENTRY_DSN` — секрет окружения (ADR-0006): не в `config/*.json`, а `--dart-define=SENTRY_DSN=…` при сборке (0.12). `SENTRY_ENVIRONMENT` — в `config/staging.json`. Сборка без `--obfuscate`/`--split-debug-info`: стек Dart читаем без загрузки символов.
- Интерфейс на английском; цвета и размеры — только из `lib/ui/tokens/`.
- Логика конфигурации визита — только в `packages/sfa_config`, не в экранах.
- Целый день без сети — штатный сценарий: всё пишется в локальную БД и уходит через outbox.
- Синхронизация и outbox — чувствительные изменения.
- Платформенный нативный код (Kotlin/Swift) — только если Flutter не справляется, и только для этого куска.

## Команды

```sh
fvm install          # поставить версию из .fvmrc
fvm flutter pub get
fvm dart format --set-exit-if-changed .   # форматирование (в CI красное при диффе)
fvm flutter analyze
fvm flutter test --coverage               # unit и виджет-тесты; отчёт: coverage/lcov.info
tool/generate.sh                          # клиент API из mobile.yaml + build_runner (drift, json, retrofit)
# Firebase-конфиг (google-services.json, GoogleService-Info.plist, lib/firebase_options.dart) не в git:
# получить у владельца или `flutterfire configure --project=octosfa`; без google-services.json
# Android не собирается. В CI пишется из GitHub Secrets (base64): scripts/ci/firebase-config.sh
fvm flutter run --dart-define-from-file=config/local.json   # API на localhost:3000
# Android-эмулятор против локального API: adb reverse tcp:3000 tcp:3000

# Интеграционные тесты (нужны Docker и запущенный эмулятор/симулятор), как в CI-джобе mobile-it:
integration_test/stack.sh up              # Postgres + образ API, проект «Demo Merch», stack.json
integration_test/run-android.sh           # Android: adb reverse + flutter test integration_test
fvm flutter test integration_test --dart-define-from-file=integration_test/stack.json   # iOS-симулятор
integration_test/stack.sh down
```
