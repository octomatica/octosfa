# ADR-0095: Релиз мобилки запускает владелец со своей машины — `tool/release.sh` вместо workflow по тегу

Статус: утверждён · 2026-10-23 · решение владельца («я бы хотел все сборки инициировать локально, не из gh», 2026-10-23); техническая часть — архитектор · изменяет [ADR-0090](0090-mobile-release-without-stores.md) п. 1, 3, 5, 8 и [ADR-0069](0069-mobile-versioning-and-releases.md) п. 7, 11 (автозаполнение `app_release`) · затрагивает RFC-3 §«Окружения и доставка», [ADR-0079](0079-slice-7-scope.md) п. 11 (В11, Г8 плана среза 7)

## Контекст

По ADR-0090 Android-сборку для тестеров запускал GitHub: тег `mobile/vX.Y.Z` → workflow на раннере `octosfa-ci` машины Manjaro; iOS владелец по-прежнему выкладывал в TestFlight со своего Mac (ADR-0029). Владелец хочет запускать **все** сборки сам, локально, а не из GitHub: один способ на обе платформы и без зависимости от того, что раннер включён и видит секреты.

## Решение

1. **Workflow `mobile-release.yml` удалён.** Релиз запускает владелец командой `apps/mobile/tool/release.sh` на своей машине после слияния PR «Release X.Y.Z» и `git pull` в `main`. Шаги по порядку, каждый можно повторить отдельно (`tool/release.sh android github`):
   - **проверка**: рабочая копия чистая, `HEAD` есть в `origin/main`, `scripts/release/mobile-release.mjs check` — версия `pubspec.yaml` = секция `CHANGELOG.md`; тег уже есть — релиз отклоняется;
   - **`android`**: `fastlane android staging` — APK staging, подписанный ключом релизов, в Firebase App Distribution с секцией CHANGELOG как заметками;
   - **`ios`** (только на Mac, по умолчанию там): `fastlane ios staging` — TestFlight, как в ADR-0029;
   - **`github`**: тег `mobile/vX.Y.Z` на `HEAD`, `git push` тега, GitHub Release «Mobile X.Y.Z (N)» через `gh` с APK, секцией CHANGELOG и автозаметками из заголовков PR с прошлого тега;
   - **`admin`**: строка `app_release` в «App versions» — `scripts/release/mobile-release.mjs publish` входит в admin API как Platform admin (`POST /api/admin/v1/auth/login`, email и пароль скрипт спрашивает без эха), создаёт `POST /api/admin/v1/app-releases` (версия и сборка из `pubspec.yaml`, обе платформы, `released`, дата релиза, заметки — секция CHANGELOG) и выходит (`/auth/logout`). Версия уже заведена (409) — строка не меняется, шаг считается выполненным. API по умолчанию staging, другой — `SFA_ADMIN_API_URL`. Решение владельца («а в локальном tool/release.sh нельзя сделать вызов /api/admin/v1/app-releases ?», 2026-10-23): автозаполнение `app_release` из «после MVP» ([ADR-0069](0069-mobile-versioning-and-releases.md) п. 11) переносится в срез 7.
2. **Секреты — только на машине владельца.** Файл ключа (`SFA_UPLOAD_KEYSTORE`) и JSON сервисного аккаунта App Distribution (`FIREBASE_APP_DISTRIBUTION_CREDENTIALS_PATH`, роль Firebase App Distribution Admin) — файлы вне репозитория, как ключ App Store Connect `.p8`; пароль ключа, DSN Sentry и ключ карты скрипт спрашивает без эха, если их нет в окружении. GitHub Environment `mobile-release`, секреты в GitHub и Ruby у пользователя раннера больше не нужны. Копия ключа — по [runbook](../runbooks/android-signing-key.md).
3. **Тег ставит скрипт** после успешной сборки, а не человек до неё: тег и GitHub Release появляются только у выпущенной версии. Правило «тег `mobile/v*` ставит владелец» сохраняется — скрипт запускает он.
4. **Напоминание о CHANGELOG.** Строки под `Unreleased` пишут PR мобилки, проверить их наличие в PR релиза уже поздно. `mobile-release.mjs reminder <base>` в CI-джобе `changes` (идёт на каждом PR) ставит предупреждение-аннотацию, если PR меняет `apps/mobile/lib/` (кроме `lib/api/generated/` и `*.g.dart`), а `CHANGELOG.md` нет. Только предупреждение, не красный CI: изменение, которого пользователь не заметит, строки не требует, а метки PR фильтры CI не учитывают. Просьба владельца 2026-10-23.
5. **Что остаётся от ADR-0090:** формат `CHANGELOG.md` и проверка версий (`scripts/release/mobile-release.mjs`), подпись Gradle ключом из `SFA_UPLOAD_KEYSTORE`, fastlane-плагин App Distribution, CI-джоб `mobile-release` (actionlint, теперь и `shellcheck` скриптов `apps/mobile/tool/`, `CHANGELOG` против `pubspec.yaml`). Workflow-файлов релиза в CI нет.
6. **Release-APK в CI не собирается** (владелец, 2026-10-23: «ничего страшного, если что-то сломается. Я пойму это запуская релиз локально»). Сборка шла 8–10 минут облачного раннера на каждое изменение Android-проекта, fastlane или `pubspec`. Поломку release-сборки владелец увидит при `tool/release.sh` и починит PR-ом до тега: тег ставится только после успешной сборки (п. 3). Джоб `mobile-release` запускается только на изменения workflow, `scripts/release/`, `apps/mobile/tool/`, `pubspec.yaml` и `CHANGELOG.md` мобилки.

Отвергнуто: оставить workflow и добавить локальный скрипт рядом — два пути к одному релизу расходятся, а GitHub-путь владелец не хочет; `workflow_dispatch` с машины — это всё ещё запуск из GitHub.

## Последствия

- Владелец запускает одну команду; на Mac она выпускает обе платформы, на Manjaro — Android и GitHub Release, iOS — потом с Mac (`tool/release.sh ios`). Нужны Android SDK и Flutter через fvm (для разработки уже есть), Ruby с Bundler (для TestFlight уже есть), `gh` с входом в GitHub.
- Строку в «App versions» не нужно заводить руками: GitHub Release и `app_release` создаёт одна команда из одной секции CHANGELOG, и они не расходятся (риск из последствий ADR-0069). Отдельный сервисный токен для API не заводится: скрипт входит обычной учётной записью Platform admin и сразу выходит, ничего не хранит.
- Нет зависимости от включённого раннера и от секретов в GitHub; ключ подписи и пароль не видит код PR, выполняемый на раннере.
- Сборка зависит от машины владельца: другая версия JDK или Android SDK даёт другой APK. Flutter закреплён через `.fvmrc`, Gradle — обёрткой. Release-APK в CI не собирается (п. 6), поэтому сломанную release-сборку (R8, подпись, Gradle) видно только при релизе. Тег и GitHub Release тогда не появляются, исправление идёт PR-ом.
- Откат: удалить тег и GitHub Release, релиз — в консоли App Distribution; вернуть workflow — восстановить `.github/workflows/mobile-release.yml` из истории (PR #302) и Environment по ADR-0090.
