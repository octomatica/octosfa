# apps/mobile — Flutter-приложение

Офлайн-приложение полевых сотрудников ([RFC-1](../../docs/rfc/0001-offline-sync.md), UX — [RFC-4](../../docs/rfc/0004-ux.md)). Управляется pub, не pnpm.

**Статус:** заготовка `flutter create` (Android и iOS, `io.octomatica.sfa`). Каркас — задача 0.8.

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
flutter pub get
flutter analyze
flutter test
flutter run
```
