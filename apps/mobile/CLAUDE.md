# apps/mobile — Flutter-приложение

Офлайн-приложение полевых сотрудников ([RFC-1](../../docs/rfc/0001-offline-sync.md), UX — [RFC-4](../../docs/rfc/0004-ux.md)). Управляется pub, не pnpm.

**Статус:** каркас (0.8): вход, токены, зашифрованная локальная БД; синхронизация и outbox (1.8, [ADR-0021](../../docs/adr/0021-mobile-sync-client.md)); экраны «Мой день», «Точки», визит, камера, «Выгрузка», обёртка геолокации (1.9); фоновая отправка WorkManager / BGTaskScheduler (1.10, [ADR-0022](../../docs/adr/0022-background-upload.md)); поля всех типов вопросов, условия видимости, фото из галереи (2.12); потоки SKU, выбор шаблона и снимок SKU в начале визита (2.11, [ADR-0033](../../docs/adr/0033-mobile-sku-snapshot-and-template-choice.md)); блок по SKU (2.13); план на устройстве, «Мой день» по плану, шаблоны плановой точки и геозона при начале визита (3.7, [ADR-0045](../../docs/adr/0045-mobile-plan-my-day-and-geofence.md)); минимальная версия приложения (3.8, [ADR-0044](../../docs/adr/0044-minimum-app-version.md)); копия ключа БД на сервере и восстановление входом (3.9, [ADR-0042](../../docs/adr/0042-db-key-copy.md)); фоновый pull и периодическая задача, деактивация на телефоне, отклонённые 30 дней, напоминание в конце дня, нехватка места (3.13, [ADR-0046](../../docs/adr/0046-mobile-sync-completion.md)). Android и iOS, `io.octomatica.sfa`; тестовая сборка staging `io.octomatica.sfa.staging` (0.12, [ADR-0013](../../docs/adr/0013-manual-test-builds.md)).

## Что внутри

| Путь | Что |
|---|---|
| `lib/main.dart`, `lib/app/` | Запуск: `AppLoader` → `AppDependencies.create` (БД, API-клиенты, `AuthRepository`, `SyncService`) → `SfaApp` (тема, экран по состоянию сессии, триггеры синхронизации, пока пользователь вошёл). Сбой хранилища ключей — экран с «Try again», ничего не удаляется (ADR-0012 п. 1) |
| `lib/config/app_config.dart`, `config/*.json` | Адрес API из конфигурации сборки: `--dart-define-from-file=config/local.json` или `config/staging.json`. Flavor `staging` запускается только с `config/staging.json` |
| Flavors: `android/app/build.gradle.kts`, `ios/Runner.xcodeproj` (схемы `production`, `staging`; конфигурации `*-staging`), `default-flavor` в `pubspec.yaml` | Идентичность приложения: `production` (по умолчанию) — `io.octomatica.sfa`, «sfa»; `staging` — `io.octomatica.sfa.staging`, «SFA Staging», ставится рядом. Адрес API flavor не задаёт — его задаёт `config/*.json` |
| Иконки и splash: `android/app/src/{main,staging}/res`, `ios/Runner/Assets.xcassets`, `LaunchScreen.storyboard` | **Сгенерированы** из `assets/brand/octosfa.svg` (`pnpm brand`, [assets/brand/README.md](../../assets/brand/README.md)); у staging своя иконка на оранжевом фоне. PNG руками не правятся |
| `lib/errors/error_reporting.dart` | Sentry (0.11): `ErrorReporting.run` (без `SENTRY_DSN` — выключен), окружение, версия приложения (SDK), тег `project` и `user.id` по сессии (`SfaApp`); `scrubEvent` вычищает email, токены, ФИО, имя устройства. Клиент мобилке не известен (контракт его не отдаёт) — тега `tenant` нет |
| `lib/api/generated/` | **Сгенерировано** из `contracts/openapi/mobile.yaml` (swagger_parser + retrofit + json_serializable). Руками не правится |
| `lib/api/http.dart` | dio без логирования тел (в них токены и персональные данные) |
| `lib/auth/` | `AuthRepository`: вход с регистрацией устройства, refresh с ротацией (один запрос за раз), `sessionExpired`; `AuthInterceptor`: access в заголовок, на 401 — refresh и один повтор |
| `lib/security/secure_store.dart` | Keychain / Android Keystore (`flutter_secure_storage`, на Android `resetOnError: false`): refresh-токен, ключ БД, id установки (`device_id`). Access — только в памяти. Ошибка хранилища — `KeyStoreException`, не «ключа нет» |
| `lib/data/db/` | drift + SQLCipher, схема 5: `users`, `projects` (одна строка) и таблицы синхронизации `sync_tables.dart` (`config_versions`, `outlets`, `products`, `product_lists`, `outlet_assortment`, `visit_plans` — план с вчерашнего дня, только активные (схема 4, ADR-0045), `visits` с атрибутами точки на начало визита, `visit_products` — снимок SKU, `answers`, `photos`, `outbox`, `sync_state`; `outlet_attributes` нет — ADR-0021 п. 10). Миграции только добавляют (схема 3 — ADR-0033 п. 7, схема 4 — ADR-0045, схема 5 — `rejected_at` у визитов и фото, ADR-0046 п. 3). `wipe()` удаляет всё по 403 `AccessRevoked` (ADR-0038 п. 4). Ключ — 256 бит из `SecureStore`; без SQLCipher БД не открывается. Рядом с файлом — `sfa.db.id` (`database_id.dart`, открытый id БД для копии ключа). `open_database.dart`: файл с id, но без ключа или с чужим ключом — `DatabaseLockedException`, `AppLoader` показывает вход «unlock» (`KeyRecovery`); без id — удаляется с событием в Sentry, как раньше (ADR-0042 п. 6, 8); фоновая задача его не трогает (ADR-0022 п. 4) |
| `lib/security/key_backup.dart`, `key_recovery.dart` | Копия ключа БД (ADR-0042): `KeyBackup` отправляет ключ в первой полной сессии синхронизации после старта и после каждого входа, пока сервер не подтвердит (сбой — тихо, следующая сессия); `KeyRecovery` — вход до открытия БД, `GET /db-keys/{db_id}`, ключ подошёл — БД и данные на месте, 404 `db_key_not_found` или не подошёл — чистая БД с событием в Sentry, 409 `other_user` (в базе данные другого сотрудника) — вход не завершается, ничего не удаляется; нет сети и любой другой ответ, в том числе 404 без кода, — ничего не удаляется. В сборке staging на «Выгрузке» — кнопка «Delete database key (test)» для приёмки S3-9 (п. 9) |
| `lib/data/visits.dart` | `VisitStore`: черновик, ответы (у вопроса блока `per_product` — по SKU), фото (`attachPhoto`/`detachPhoto` — строка фото и id в ответе одной транзакцией; у строки фото нет SKU — фото принадлежит ответу, в чьём значении стоит, ADR-0027 п. 5); «Отметить остальные» и её отмена (`answerUnanswered`/`removeUnchanged`); `complete` в одной транзакции удаляет скрытые ответы (у `per_product` — по паре «вопрос × SKU») и ставит визит и его фото в outbox |
| `lib/data/field_data.dart` | `FieldData`: чтение для экранов — точки, визиты дня, строки «Моего дня» (`watchDayRows`: план на окно дат с активными точками, визиты, текущий конфиг) и плановый визит точки на дату (`planAt`), неотправленное, текущий конфиг, визит с ответами, фото и снимком SKU (потоки drift); ассортимент списка в точке в порядке снимка, «SKU полны для версии», флаг «Отметить остальные» |
| `lib/location/geolocation.dart` | Единственная обёртка геолокации (mvp-plan, #53): `Geolocation.current()` — разрешение, служба, таймаут 10 с (или свой у вызова: 3 с без `gps.required`, ADR-0045); нет координат — `LocationUnavailable`, визит идёт дальше. `geolocator` импортирует только этот файл (`test/architecture_test.dart`) |
| `lib/photos/` | `camera.dart` — `CameraSource` поверх плагина `camera` (единственный импорт плагина); `gallery.dart` — `GallerySource` поверх `image_picker` (единственный импорт; только у вопроса с `allow_gallery`), `PhotoSource`; `photo_processing.dart` — в изоляте: поворот по EXIF, длинная сторона 1600 px, JPEG 80, без EXIF (геометка и модель телефона не уходят), оригинал удаляется; возвращает `DateTimeOriginal` до удаления EXIF — дата съёмки фото из галереи (у него нет координат) |
| `lib/app/field_work.dart` | `FieldWork` (данные, визиты, геолокация, камера, каталог фото) и `SyncControls` для экранов; собирается в `AppDependencies` |
| `lib/sync/` | `SyncService`: одна сессия за раз (pull → визиты → фото); pull пяти потоков одним запросом (`plans` — сразу, как `outlets`; очистка удаляет план раньше вчерашнего дня), страницы SKU — только после конфига того же ответа, метка «SKU полны» (ADR-0031 п. 1, ADR-0033 п. 6); `context` визита — атрибуты, на которые ссылаются условия шаблона; срок повтора у каждой записи outbox, ответы по RFC-1, ADR-0018/0019/0020/0021, очистка через 7 дней (отклонённые — через 30 дней от отказа), без pull, пока у токена есть `upload_until` (деактивирован, ADR-0046 п. 2), `watchStatus()` для индикатора. `SyncScheduler`: запуск и возврат, каждые 15 минут на переднем плане, «визит завершён» (только вверх), ручной; при входе ставит периодическую задачу ОС, при выходе снимает; при сворачивании с непустым outbox ставит задачу отправки; держит порт приложения, по которому задачи просят приложение провести полную сессию. `process_ports.dart`: `PortService`/`callPort` между изолятами процесса и `SessionLock` — одна сессия на процесс (ADR-0022 п. 3) |
| `lib/sync/app_version.dart`, `lib/features/update/` | Минимальная версия (ADR-0044): `AppVersionInterceptor` (у обоих dio) шлёт `X-App-Version` и `X-Config-Schema-Version`, хранит `X-Min-App-Version` любого ответа в `sync_state` (`app.min_version`); «устарело» считается сравнением версий при чтении (`SyncStatus.appUpdateRequired`, `FieldData.appUpdateRequired`). Пока устарело: новый визит не начинается (карточка точки), начатый доделывается, outbox уходит; экран «Update the app» — только когда нет визита в работе и outbox пуст (`SyncStatus.appBlocked`, `HomeScreen`), кнопка «Check again» — синхронизация |
| `lib/background/` | Фоновая синхронизация (ADR-0022, ADR-0046): `os_background_tasks.dart` — единственный импорт `workmanager`: задача отправки `io.octomatica.sfa.upload` (Android — одноразовая с сетью, `keep`, повтор от 30 с; iOS — BGProcessingTask) и периодическая `io.octomatica.sfa.sync` (Android — раз в 15 минут с сетью, `update`; iOS — BGAppRefreshTask), диспетчер задач; `background_sync.dart` — поручает сессию живому приложению, иначе сама проводит полную сессию под замком и переставляет напоминание; БД сама не удаляет и не создаёт (`BackgroundDependencies.open`), удаляет только по 403 `AccessRevoked`. Идентификаторы — те же в `Info.plist` и `AppDelegate.swift` (`test/architecture_test.dart`) |
| `lib/reminders/` | Напоминание в конце дня (ADR-0046 п. 4): `reminder_schedule.dart` — ближайшее `HH:MM` по часам телефона; `end_of_day_reminder.dart` — одна нотификация с числом неотправленных визитов, переставляется при каждом изменении outbox, разрешение — один раз после первого завершённого визита; `local_notifications.dart` — единственный импорт `flutter_local_notifications` (Android — неточный будильник) |
| `lib/device/` | Сведения об устройстве для входа (модель, ОС, версия приложения); `storage.dart` — свободное место (единственный импорт `storage_space`), меньше 500 МБ — предупреждение перед визитом |
| `lib/session/`, `lib/features/` | BLoC сессии и входа; экраны: вход, `home/` («Мой день»: начатый визит, план на сегодня по порядку со статусами «не начат / в процессе / завершён», визиты вне плана — `day_plan.dart`, дата плана и связь с визитом по поясу точки; «Точки»; карточка точки `openOutlet` с пометкой «In today's plan», выбором шаблона (с планом — названный планом или любой по `applies_to`, без плана — `allow_unplanned`) и запуском визита; предупреждение «вне геозоны» с «Start anyway» в той же карточке; шаблон с блоком по SKU ждёт полного списка SKU — ADR-0033, ADR-0045), `visit/` (`VisitBloc`, визит, блок, камера, просмотр фото; пропуски и ошибки — из `validateAnswers` sfa_config; `start_visit.dart` — доступные шаблоны, плановый визит точки на сегодня, координаты и геозона начала (`locateStart`), снимок SKU в транзакции создания визита; `visit_context.dart` — контекст условий: атрибуты точки и снимок SKU на начало визита (ADR-0033 п. 3), дата визита в поясе точки по ADR-0025; `answer_field.dart` — поле по типу вопроса; `product_block_screen.dart` — блок по SKU (RFC-4 «Блок по SKU»): ленивый список строк по категориям с липкими заголовками, первый вопрос в строке, остальные раскрываются по условиям, поиск по названию и коду, чипы «все / не заполнено / с пропусками», бренд и категория, «заполнено X из Y», после ответа, заполнившего строку (касанием или уходом из поля ввода — «Готово» на клавиатуре), — переход к следующей не начатой, «Отметить остальные: есть на полке» по флагу проекта с подтверждением и отменой 10 с; каждая строка следит только за своим SKU (`BlocSelector`), ввод не перестраивает список; под названием — бренд, атрибут `volume` (если есть) и код; `product_rows.dart` — статус строки и фильтры; `answer_errors.dart` — ошибки простыми словами; скрытые условиями вопросы и блоки не показываются, их ответы и фото удаляются при завершении), `upload/` («Выгрузка», причины отказа простыми словами) |
| `lib/ui/widgets/` | Общие элементы RFC-4: переключатель Да/Нет, `NumberField` (−/+ у целых) и `MoneyField` (разделитель по региону телефона, валюта проекта), `ChoiceChips` (до 5 вариантов — чипы, больше — нижняя панель с поиском), `TextAnswerField`, `DateField`/`DateRangeField` (Material-пикер на Android, колесо Cupertino на iOS), нижняя панель действия, заголовок блока с прогрессом, слот фото, индикатор синхронизации. Поля ввода не перезаписывают текст, пока в них печатают: каждый символ сразу сохраняется |
| `lib/ui/tokens/` | Токены стиля RFC-4: цвета (контраст текста ≥ 7:1 проверяет тест), шкалы, темы. Экраны используют только их |
| `integration_test/` | Интеграционные тесты на эмуляторе/устройстве против API и MinIO в контейнерах (`stack.sh`): вход (`app_test.dart`), визит от списка точек до сервера через перезапуск, с поддельными камерой и геолокацией (`visit_test.dart`), визит по плану из «Моего дня» до сервера под вторым сотрудником стенда (`plan_test.dart`), синхронизация с обрывами на каждом шаге (`sync_test.dart`), фоновые задачи WorkManager при закрытом и свёрнутом приложении: отправка и pull, периодическая задача (`background_test.dart`); блок на 100 SKU открывается не дольше 1 с, без сервера (`product_block_test.dart`, S2-UI1; эмулятор — слабый профиль: 2 ядра, 3 ГБ); `all_test.dart` запускает все одной сборкой приложения |
| `tool/generate.sh` | Перегенерация клиента API и `*.g.dart` |
| `tool/staging.sh` | Команда Flutter для сборки staging: `--flavor staging`, `config/staging.json`, `SENTRY_DSN` из окружения |

Flutter SDK закреплён через fvm в `.fvmrc`. Все команды — через `fvm flutter` / `fvm dart`; смена версии — `fvm use <версия>` отдельным PR.

## Стек

BLoC, drift + SQLCipher, dio; camera, image_picker (галерея), geolocator, image (обработка фото, EXIF), timezone (дата визита в поясе точки), intl (десятичный разделитель региона), workmanager, flutter_local_notifications (напоминание; Android-сборка с desugaring), storage_space (свободное место), flutter_secure_storage, firebase_core (конфиг Firebase — в `lib/firebase_options.dart`, не в git). Material 3 с собственными токенами, на iOS — адаптивные (`.adaptive`) элементы.

## Правила

- API-клиент и модели генерируются из `contracts/openapi/mobile.yaml`; ручных моделей API нет. Поменялся контракт или таблицы drift — `tool/generate.sh` и коммит результата (CI: `scripts/ci/mobile-codegen-check.sh`).
- Шифрование БД: `hooks.user_defines.sqlite3.source: sqlcipher` в `pubspec.yaml` — `package:sqlite3` собирает SQLCipher на всех платформах, включая хост `flutter test`. Не убирать: `AppDatabase.open` откажется открывать БД без SQLCipher.
- Токены и тела запросов не логируются. Access-токен не сохраняется на диск.
- `SENTRY_DSN` — секрет окружения (ADR-0006): не в `config/*.json`, а `--dart-define=SENTRY_DSN=…` при сборке (`tool/staging.sh` берёт его из переменной окружения). `SENTRY_ENVIRONMENT` — в `config/staging.json`. Сборка без `--obfuscate`/`--split-debug-info`: стек Dart читаем без загрузки символов.
- Интерфейс на английском; цвета и размеры — только из `lib/ui/tokens/`.
- Логика конфигурации визита — только в `packages/sfa_config`, не в экранах.
- Целый день без сети — штатный сценарий: всё пишется в локальную БД и уходит через outbox.
- Синхронизация и outbox — чувствительные изменения.
- Разрешения: камера и геолокация «при использовании» (`AndroidManifest.xml`, `Info.plist`); в `Info.plist` есть и `NSLocationAlwaysAndWhenInUseUsageDescription` — `geolocator_apple` содержит вызов `requestAlwaysAuthorization`, без ключа App Store Connect шлёт ITMS-90683; плагин всё равно спрашивает только «при использовании», раз есть ключ `WhenInUse` (`test/architecture_test.dart`); `RECORD_AUDIO`, который добавляет плагин `camera`, убран (`tools:node="remove"`) — видео не снимаем. Галерея — системный выбор фото (на Android без разрешений); на iOS `NSPhotoLibraryUsageDescription`: `image_picker` читает полные метаданные ради даты съёмки (`test/architecture_test.dart`).
- Платформенный нативный код (Kotlin/Swift) — только если Flutter не справляется, и только для этого куска.
- Фон ОС (ADR-0022, ADR-0046): на iOS `UIBackgroundModes: fetch, processing` и `BGTaskSchedulerPermittedIdentifiers` в `Info.plist`, регистрация задач в `AppDelegate.swift` — настройка плагинов `workmanager` и `flutter_local_notifications`, своего Swift нет. Фоновая задача проводит полную сессию (pull тоже); на Android её исполняет отдельный движок без экранов. Ответ «повторить» перезапускает задачу только на Android; на iOS следующая ставится при следующем сворачивании. Sentry в фоновом изоляте — только Dart-SDK (`ErrorReporting.runBackground`): нативный SDK общий для процесса и принадлежит приложению. Проверить запуск задачи на iPhone — Xcode: `e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"io.octomatica.sfa.upload"]` (или `io.octomatica.sfa.sync`) в паузе отладчика.
- Уведомления: только локальное напоминание (ADR-0046 п. 4); `POST_NOTIFICATIONS` и `RECEIVE_BOOT_COMPLETED` в манифесте, `SCHEDULE_EXACT_ALARM` нет (`test/architecture_test.dart`). Разрешение спрашивается своим пояснением после первого завершённого визита, не при запуске.
- Имена flavors одинаковы в Gradle и в схемах Xcode (Flutter сопоставляет `--flavor` с обоими); новая конфигурация Xcode для staging — в трёх списках (проект, `Runner`, `RunnerTests`). Проверяет `test/config/flavors_test.dart`; Android-вариант staging собирает CI (`mobile-it`), iOS — только сборка на Mac.
- CI не подписывает релизным ключом и не выкладывает сборки (ADR-0013, до среза 7).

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
integration_test/stack.sh up              # Postgres, MinIO, образ API; проект «Demo Merch», точка и конфиг; stack.json
integration_test/emulator.sh start        # Android: AVD sfa-it-29 (MOBILE_IT_AVD) на порту 5584 с чистого состояния, как раннер mobile-it на машине владельца (infra/CLAUDE.md); затем ANDROID_SERIAL=emulator-5584
integration_test/run-android.sh           # Android: adb reverse (API и хранилище фото) + flutter test integration_test/all_test.dart (одна сборка)
fvm flutter test integration_test/all_test.dart --dart-define-from-file=integration_test/stack.json   # iOS-симулятор
integration_test/stack.sh down
```

## Тестовая сборка staging

До среза 7 её собирает владелец на своей машине и ставит сам ([ADR-0013](../../docs/adr/0013-manual-test-builds.md)), CI-выкладки нет. Сборка `io.octomatica.sfa.staging` с названием «SFA Staging» ходит в `api.staging.sfa.octomatica.io` и шлёт ошибки в Sentry с окружением `staging`; на телефоне она стоит рядом с обычной `io.octomatica.sfa`. DSN мобильного проекта Sentry — в переменной окружения, не в репозитории и не в истории shell (например, `read -rs SENTRY_DSN && export SENTRY_DSN`). Без него сборка работает, но ошибки в Sentry не уходят (скрипт предупредит).

Номер сборки — из `version` в `pubspec.yaml`; чтобы отличать сборки на телефоне, добавь `--build-number <N>` (растущее число).

**Android** (из `apps/mobile`; подпись — отладочным ключом этой машины, как у `release` в `build.gradle.kts`):

```sh
tool/staging.sh build apk                  # build/app/outputs/flutter-apk/app-staging-release.apk
adb install -r build/app/outputs/flutter-apk/app-staging-release.apk   # телефон по USB с отладкой
tool/staging.sh build appbundle            # AAB: build/app/outputs/bundle/stagingRelease/app-staging-release.aab
tool/staging.sh run --release -d <device>  # или собрать, поставить и запустить одной командой
```

APK можно и переслать на телефон файлом: установка из неизвестных источников. Обновление поверх ставится, только если сборка подписана тем же ключом: собирай на одной машине или удали прежнюю.

**iOS** (Mac с Xcode; подпись — автоматическая, команда разработчика `DEVELOPMENT_TEAM` в проекте; iPhone по кабелю, в режиме разработчика):

```sh
fvm flutter devices                        # id iPhone
tool/staging.sh run --release -d <iPhone>  # собрать, подписать, поставить и запустить
```

Если подпись не проходит (нет профиля для `io.octomatica.sfa.staging`): `open ios/Runner.xcworkspace` → схема `staging` → таргет Runner → Signing & Capabilities → для конфигураций `*-staging` выбрать команду, затем повторить команду. Из Xcode можно и запускать: после `tool/staging.sh build ios` выбрать схему `staging`, свой iPhone и Product → Run (Xcode возьмёт адрес и DSN из последней сборки Flutter). Сборка для раздачи — `tool/staging.sh build ipa` (нужен профиль Ad Hoc или Development с UDID телефона).

Отладочный запуск против staging с горячей перезагрузкой: `tool/staging.sh run -d <device>`. Без скрипта — то же самое руками: `fvm flutter build apk --flavor staging --dart-define-from-file=config/staging.json --dart-define=SENTRY_DSN="$SENTRY_DSN"`.
