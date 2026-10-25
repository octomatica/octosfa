# packages/help — @sfa/help

Статьи справки админки (`docs/help/`, [ADR-0084](../../docs/adr/0084-admin-help.md)) для двух читателей: админка кладёт их в бандл, API — в запросы ИИ-помощника ([ADR-0122](../../docs/adr/0122-help-assistant.md) п. 4). Без зависимостей и без чтения файлов: тексты интерфейса и сессия — в админке, файлы читает API (`apps/api/src/modules/assistant/knowledge.ts`), админка — `import.meta.glob`.

| Путь | Что |
|---|---|
| `src/article.ts` | Формат статьи: `parseArticle` (frontmatter `title`/`roles`/`routes`/`order`, ошибка — с именем файла), `frontmatterOf`, роли справки (`HELP_ROLES`, `helpRoles(isPlatformAdmin, memberships, projectId?)` — в проекте только роли в нём), разделы (`HELP_SECTION_DIRS`), `visibleArticles` (порядок дерева), `articleForRoute`, `linkedArticle` (относительная ссылка → `id` статьи) |
| `src/routes.ts` | `ROUTE_ROLES` — маршруты админки и кому они открыты (`apps/admin/src/lib/access.ts`); `NOT_SCREENS`; `screenPath(route, roles, params)` — адрес экрана или `undefined` (закрыт ролям, не экран, неизвестный параметр) |

## Правила

- Новый маршрут админки — строка в `ROUTE_ROLES`: `apps/admin/src/lib/help-coverage.test.ts` сверяет таблицу с роутером и требует статью для каждой роли; помощник по ней решает, кому показать кнопку экрана.
- Пакет работает и в браузере, и в Node: без `node:*` и без зависимостей.
- От `apps/*` не зависит.

## Команды

```sh
pnpm --filter @sfa/help lint
pnpm --filter @sfa/help typecheck
pnpm --filter @sfa/help test   # Vitest + coverage/lcov.info
```
