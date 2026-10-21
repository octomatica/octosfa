# ADR-0029: Сборка staging для iPhone уходит в TestFlight через fastlane с Mac владельца

Статус: утверждён · 2026-10-21 (PR #136) · затрагивает [ADR-0013](0013-manual-test-builds.md) п. 2 (iOS ставится через Xcode на свой iPhone); RFC-3 §«Окружения и доставка» (строка о мобилке)

## Контекст

По ADR-0013 сборку staging для iPhone владелец ставит из Xcode по кабелю или раздаёт `.ipa` с профилем Ad Hoc (нужен UDID каждого телефона). Владелец попросил настроить fastlane для сборки и загрузки, начиная с TestFlight для staging: так сборка ставится на любой iPhone тестера через приложение TestFlight, без кабеля и списка UDID, а будущая выкладка в срезе 7 начнётся с готовых сценариев.

Пункт 1 ADR-0013 (CI не собирает и не выкладывает сборки до среза 7) этим не задевается, если fastlane запускает сам владелец на своём Mac.

## Решение

1. Сценарий fastlane `ios staging` (`apps/mobile/fastlane/Fastfile`) собирает `io.octomatica.sfa.staging` через `tool/staging.sh build ipa` (flavor, `config/staging.json`, `SENTRY_DSN`) и загружает в TestFlight только для внутренних тестеров (без внешнего тестирования и проверки Apple).
2. Запускает его владелец на своём Mac: `bundle exec fastlane ios staging` из `apps/mobile`. В CI сценарий не запускается, workflow выкладки нет — это по-прежнему срез 7 (ADR-0013 п. 1, 5).
3. Доступ к App Store Connect — ключ App Store Connect API (роль App Manager): идентификатор ключа, issuer и путь к файлу `.p8` — в переменных окружения Mac, не в репозитории (ADR-0006). Без `SENTRY_DSN` сценарий отказывается собирать: сборка для тестеров должна слать ошибки.
4. Подпись — сертификат дистрибуции в связке ключей Mac (как сейчас в Xcode, профиль «OctoSFA Staging»); профиль App Store для экспорта fastlane скачивает или создаёт через тот же ключ API. `match` и общий репозиторий сертификатов не заводим: сборщик один.
5. Номер сборки — следующий после последнего в TestFlight (переопределяется `BUILD_NUMBER`); версия — из `pubspec.yaml`.
6. Ручной путь ADR-0013 (Xcode по кабелю, APK по USB) остаётся.

## Последствия

- Проще: сборка ставится тестеру через TestFlight, номер сборки растёт сам; в срезе 7 тот же Fastfile получает сценарии production и Android и запуск из CI (например, на self-hosted раннере на Mac владельца).
- Сложнее: новая зависимость — fastlane (Ruby, MIT) через `Gemfile` в `apps/mobile`; на Mac нужен Ruby не системный (Homebrew или rbenv) и `bundle install`. Ключ App Store Connect API — новый секрет владельца: при утечке им можно загружать сборки и менять записи приложений, поэтому роль — App Manager, а не Admin, и при утечке ключ отзывается в App Store Connect.
- Сборку iOS по-прежнему не проверяет CI: поломка сценария обнаружится при запуске; файлы сценария сверяет с проектом Xcode тест `test/config/fastlane_test.dart`.
- Строку RFC-3 о мобилке дополнить: до среза 7 владелец может выкладывать staging для iPhone в TestFlight со своего Mac.
