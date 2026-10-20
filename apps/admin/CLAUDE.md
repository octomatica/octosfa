# apps/admin — @sfa/admin

Веб-админка и отчёты: React, Vite, TanStack Router + Query, shadcn/ui; гриды — AG Grid Community, графики — ECharts; конструктор визита — dnd-kit, без react-hook-form ([ADR-0032](../../docs/adr/0032-builder-without-react-hook-form.md)) ([RFC-3](../../docs/rfc/0003-architecture-and-process.md), UX — [RFC-4](../../docs/rfc/0004-ux.md), отчёты — [RFC-5](../../docs/rfc/0005-reporting.md)).

**Статус:** каркас (0.7): вход и сессия ([ADR-0002](../../docs/adr/0002-user-authentication.md)), Platform admin — клиенты и проекты клиента с созданием ([ADR-0003](../../docs/adr/0003-tenant-project-fields-and-timezones.md)), Project admin / наблюдатель / супервайзер — список своих проектов; шаблон визита проекта (1.4, 2.8): текущая версия, история, черновик ([ADR-0028](../../docs/adr/0028-config-draft.md)) — загрузка JSON в черновик, публикация с ошибками по месту в документе и сводкой изменений, «Revert changes», конфликт ревизий («Load current draft», «Download my file»), скачивание черновика и версии; точки проекта (1.5) — импорт CSV/XLSX, шаблон файла, список с поиском и фильтром «без сотрудника», назначение и снятие полевого сотрудника — для Platform admin и Project admin; визиты проекта (1.11) — список в AG Grid Community с фильтрами по местной дате точки и сотруднику, подгрузка страниц по курсору, карточка визита с ответами по блокам шаблона и фото «загружено / ждёт загрузки» — для Platform admin и Project admin (наблюдатель — срез 5, супервайзер — срез 4); SKU, списки SKU и матрица (2.5, [ADR-0030](../../docs/adr/0030-product-and-list-import.md)) — импорт SKU с шаблоном, список с поиском и фильтрами по бренду и категории, создание списка (ключ, название, вид), состав или правила списка постранично, импорт файла списка с шаблоном по виду, карточка точки с ассортиментом по спискам (ссылка — код точки в списке точек) — для Platform admin и Project admin; настройки проекта для устройства (2.6, [ADR-0031](../../docs/adr/0031-product-sync-streams.md) п. 8) — переключатель «Mark the rest: on shelf» (`/projects/$projectId/settings`, ссылка «Settings» в разделах проекта) — для Platform admin и Project admin; конструктор визита (2.9, `/projects/$projectId/builder`, ссылка «Open builder» на странице шаблона) — колонка «Structure»: дерево «шаблон → блоки → вопросы», перетаскивание блоков и вопросов (внутри блока и между блоками одного шаблона), «+ template», «+ block», «+ question»; колонка «Editor»: шаблон (название, ключ, `allow_unplanned`, GPS, длительность, валюта документа), блок (обязательность, `single`/`per_product` и список SKU проекта) и вопрос (текст, ключ, тип, обязательность, подсказка, параметры типа, варианты с порядком перетаскиванием, «Allow gallery»); ключ следует за текстом у нового элемента и только читается, если он есть в какой-либо опубликованной версии; автосохранение черновика с ревизией, «Publish» (сначала сохраняет), «Revert changes», «Import JSON», «Export JSON», конфликт ревизий как на странице шаблона; условия (`applies_to`, `visible_if`, `product_filter`) показываются и сохраняются как есть, их редактор и колонка «Preview» — задача 2.10 — для Platform admin и Project admin. Интерфейс только на английском (RFC-0).

## Что внутри

| Путь | Что |
|---|---|
| `src/main.tsx`, `src/app.tsx` | Запуск: восстановление сессии из cookie, затем роутер; смена сессии перезапускает guard'ы, выход чистит кэш запросов |
| `src/router.tsx` | Маршруты (TanStack Router, в коде, без генерации) и guard'ы `beforeLoad` по роли |
| `src/lib/api.ts` | `createApi`: клиент `@sfa/api-client` + сессия. Access — только в памяти; refresh — cookie `httpOnly` API (`credentials: "include"`). На 401 — один refresh и повтор запроса; refresh один на всю страницу и под Web Lock для всех вкладок (повтор использованного refresh API считает кражей) |
| `src/lib/access.ts` | Кто куда: `redirectFor` (guard), `homePath`, `ownProjects` (членства с ролями админки), `canPublishConfig`, `canViewVisits` (ссылка «Visits»: Platform admin, Project admin) |
| `src/lib/validation.ts` | Правила полей форм создания; пределы — как в `admin.yaml` (тест сверяет с файлом) |
| `src/lib/error-reporting.ts` | Sentry (0.11): `initErrorReporting` (без DSN — выключен), теги `tenant`/`project` из параметров маршрута или единственного проекта пользователя, `user.id`; `scrubEvent` вычищает токены, email, ФИО, query-строки. Ошибки отрисовки экрана — через `defaultOnCatch` роутера |
| `src/lib/errors.ts` | `ApiError`, `unwrap`, отказ API → ошибка у нужного поля |
| `src/features/` | Формы создания (в т.ч. списка SKU: занятый ключ, 409 — у поля ключа), запросы TanStack Query (`queries.ts`), импорт файла со счётчиками и ошибками строк (`file-import.tsx`, общий для точек, SKU и списков), поиск с задержкой и листание страниц (`list-controls.tsx`) |
| `src/pages/` | Экраны: вход, клиенты, проекты клиента, свои проекты, шаблон визита проекта (`/projects/$projectId/template`; загружать могут Platform admin и Project admin), точки проекта (`outlets-page.tsx`) и карточка точки с ассортиментом (`outlet-page.tsx`), SKU (`products-page.tsx`), списки SKU (`product-lists-page.tsx`), настройки проекта (`project-settings-page.tsx`), визиты (`visits-page.tsx`, AG Grid) и карточка визита (`visit-page.tsx`) — обе грузятся лениво (`lazyRouteComponent`), чтобы AG Grid не попадал в общий бандл; конструктор визита (`visit-builder-page.tsx`) — тоже лениво (dnd-kit) и во всю ширину окна (`staticData.wide` маршрута, `app-layout.tsx`) |
| `src/lib/builder/` | Чистая логика конструктора (2.9), общая с 2.10: `document.ts` — дерево черновика с id узлов (`fromDocument`/`toDocument` без потери полей, в т.ч. условий), поиск (`locate`, `nodeAtPath` — узел по пути ошибки публикации), операции (`add…`, `removeNode`, `move…`, `applyDrop`/`canDrop` для перетаскивания, `setText` — ключ из текста, `setKey`, `setQuestionType`, `setRepeat`), занятые ключи и блокировка ключа (`takenKeys`, `isKeyEditable`); `keys.ts` — ключ из текста, уникальный ключ, ошибки ключа, ключи опубликованных версий; `question-types.ts` — типы вопросов и их параметры (тест сверяет со схемой `@sfa/config`) |
| `src/features/builder/` | Экран конструктора: дерево с dnd-kit (`structure.tsx`), редактор узла (`editor.tsx`), поля (`fields.tsx`; `ConditionSlot` — место редактора условий 2.10), автосохранение (`autosave.ts`), общий контекст (`context.ts`) |
| `src/features/draft-outcome.tsx` | Итог действия над черновиком (публикация, ошибки по месту, сводка, конфликт ревизий), чтение JSON-файла и скачивание — общие для страницы шаблона и конструктора |
| `src/lib/config-changes.ts` | Сводка изменений публикации одной строкой и по элементам (`summarizeChanges`, `describeChange`) |
| `src/lib/condition-editor.ts` | Модель редактора условий конструктора (2.10, экран — после 2.9): группы «All of»/«Any of» до 3 уровней, `fromCondition`/`toCondition` без потерь (корневое сравнение — `bare`, `not`, глубже 3 и неизвестное — элементы «только чтение»), источники по месту условия (`availableSources`, RFC-2, ADR-0026 п. 4–5), операторы — `CONDITION_OPERATORS` из `@sfa/config`, поле значения по типу, `brokenReferences` — ссылки `q` не назад (те же проверки, что публикация, `conditionIssues`) |
| `src/lib/condition-text.ts` | Условие человеческим языком: «Show if On shelf? = No and format in (super, hyper)» (`describePlace`, `conditionText`; части `source`/`value` для выделения) |
| `src/lib/visit-format.ts` | Местное время точки, координаты («No coordinates», S1-6), текст ответа, раскладка ответов и фото по блокам шаблона (ключи вне шаблона — «Other answers») |
| `src/lib/outlet-file.ts` | Шаблон файла точек (столбцы сверяются с описанием `ImportOutletsRequest` в `admin.yaml`), CSV и скачивание шаблона, формат и base64 выбранного файла |
| `src/lib/product-file.ts` | Шаблоны файлов SKU, статического списка и матрицы (столбцы сверяются с описаниями `ImportProductsRequest` и `ImportProductListRequest` в `admin.yaml`) |
| `src/components/ui/` | Компоненты shadcn/ui (исходники в репозитории, `components.json`) |
| `src/testing/fake-api.ts` | Фейковый API для unit-тестов |
| `e2e/` | Playwright: `global-setup.ts` (Postgres, MinIO и образ API в контейнерах на одной сети; миграции и пароли пользователей — командами того же образа), `admin.spec.ts` (S0-1, S0-W1…S0-W4), `visit-builder.spec.ts` (2.9: шаблон из блока `single` и блока `per_product` со списком, перетаскивание вопроса между блоками, автосохранение, ошибка публикации по месту, публикация; проект «Acme Audit» под Platform admin — остальные спецификации работают с «Acme Retail»), `visit-template.spec.ts` (S1-2, S1-P1, S2-8: загрузка в черновик, публикация, сводка, отмена), `outlets.spec.ts` (S1-3, S1-I2: импорт шаблона и файла с ошибками, назначение и снятие), `products.spec.ts` (S2-2, S2-I1, S2-3: импорт шаблона SKU, матрица с ошибками строк, ассортимент на карточке точки; точки берёт из `outlets.spec.ts` — порядок файлов важен), `visits.spec.ts` (S1-A1, S1-6: визиты, отправленные через мобильный API, фото загружено в MinIO по presigned PUT; список, фильтры, карточка) |
| `Dockerfile`, `nginx.conf` | Образ для окружений: статическая сборка в nginx без root на `:8080`, адрес API — `--build-arg VITE_API_BASE_URL` (задача 0.9) |

## Правила

- API вызывается только через сгенерированный `@sfa/api-client`; ручных типов ответов API нет (типы — `components["schemas"][…]`).
- Токены не попадают в `localStorage`, `sessionStorage`, URL и логи. Refresh скрипт не видит вообще.
- Права решает API; guard'ы и скрытые кнопки только не пускают на экран, который API всё равно отклонит.
- Адрес API — `VITE_API_BASE_URL` при сборке (не задан — тот же origin; dev-сервер по умолчанию ходит в `http://localhost:3000`). Origin админки должен совпадать с `ADMIN_ORIGIN` API: CORS только для него.
- Sentry — `VITE_SENTRY_DSN`, `VITE_SENTRY_ENVIRONMENT`, `VITE_SENTRY_RELEASE` при сборке (DSN попадает в публичный бандл — так устроен Sentry). Source maps: сборка всегда делает скрытые (`hidden`), загружает их в Sentry только при `SENTRY_AUTH_TOKEN` (+ `SENTRY_ORG`, `SENTRY_PROJECT`), Dockerfile удаляет их до nginx. Токен — только секрет сборки (`--secret id=sentry_auth_token`), не `--build-arg`.
- Тексты интерфейса — на английском.
- Конфигурация визита — через `@sfa/config` (те же схемы и вычислитель условий, что и в API).
- Конструктор правит черновик через чистые функции `src/lib/builder/`: поля, которых редактор не знает (условия, неизвестные поля), сохраняются как есть. Поля пишут прямо в документ, который сохраняется сам, отдельной отправки формы нет — поэтому react-hook-form не подключён ([ADR-0032](../../docs/adr/0032-builder-without-react-hook-form.md)).
- Сводные таблицы считает сервер; AG Grid Enterprise не используем. Модули AG Grid регистрируются по одному (`ModuleRegistry.registerModules`), не `AllCommunityModule`; гриды не сортируют страницу сами, если порядок задаёт сервер.
- Ссылки на фото — presigned GET от API на 15 минут: карточка перечитывается каждые 10 минут (`VISIT_REFRESH_MS`); ссылки не кэшировать и не логировать.
- От `apps/*` не зависит в коде. E2E запускает образ API (`apps/api/Dockerfile`), ничего из него не импортирует.

## Команды

```sh
pnpm --filter @sfa/admin dev         # dev-сервер :5173 против API на :3000 (pnpm infra:up, db:migrate, pnpm --filter @sfa/api start)
pnpm --filter @sfa/admin build       # сборка в dist/ (VITE_API_BASE_URL — адрес API)
pnpm --filter @sfa/admin lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/admin format      # применить форматирование
pnpm --filter @sfa/admin typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/admin test        # Vitest (jsdom) + отчёт coverage/lcov.info (порог — по строкам изменений, в CI)
pnpm --filter @sfa/admin e2e         # Playwright: сборка + preview :4173, образ API на :3100, Postgres и MinIO (:3101) в контейнерах (нужен Docker)
```

E2E:

- Браузер — Chromium Playwright: `pnpm --filter @sfa/admin exec playwright install chromium`. Другой Chromium — `E2E_CHROMIUM_PATH=/путь/к/chrome`.
- Образ API — `E2E_API_IMAGE`; не задан — `global-setup.ts` собирает `octosfa-api:e2e` из рабочего дерева. Порт API на хосте — `E2E_API_PORT` (по умолчанию 3100). Лог API прогона — `test-results/api.log`, отчёт — `playwright-report/`.
- Фото: MinIO с фиксированным портом на хосте `E2E_MINIO_PORT` (по умолчанию 3101). API подписывает ссылки для `minio:9000` (адрес в сети прогона); браузер ходит туда по правилу `--host-resolver-rules` из `playwright.config.ts`, тест загружает файл на порт хоста с подписанным заголовком `Host`.
- Один воркер, без повторов: сценарии делят одну базу (S0-1 создаёт «Demo»).
- В CI — job `Admin e2e (Playwright)` в `.github/workflows/ci.yml`: собирает образ API (тот же, что идёт на staging) и передаёт его в `E2E_API_IMAGE`. Запускается по изменениям админки, API, `packages/{db,api-client,config}`, контрактов и `.dockerignore`; при падении выкладывает отчёт, трейсы и лог API.
