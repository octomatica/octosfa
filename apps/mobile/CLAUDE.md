# apps/mobile — Flutter-приложение

Офлайн-приложение полевых сотрудников ([RFC-1](../../docs/rfc/0001-offline-sync.md), UX — [RFC-4](../../docs/rfc/0004-ux.md)). Управляется pub, не pnpm.

**Статус:** заготовка `flutter create` (Android и iOS, `io.octomatica.sfa`). Каркас — задача 0.8.

Flutter SDK закреплён через fvm в `.fvmrc`. Все команды — через `fvm flutter` / `fvm dart`; смена версии — `fvm use <версия>` отдельным PR.

## Стек

BLoC, drift + SQLCipher, dio; camera, geolocator, workmanager, flutter_secure_storage. Material 3 с собственными токенами, на iOS — адаптивные (`.adaptive`) элементы.

## Правила

- API-клиент и модели генерируются из `contracts/openapi/mobile.yaml`; ручных моделей API нет.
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
fvm flutter test --coverage               # отчёт: coverage/lcov.info
fvm flutter run
```
