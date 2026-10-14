# apps/admin — @sfa/admin

Веб-админка и отчёты: React, Vite, TanStack Router + Query, shadcn/ui; гриды — AG Grid Community, графики — ECharts; конструктор визита — dnd-kit, react-hook-form ([RFC-3](../../docs/rfc/0003-architecture-and-process.md), UX — [RFC-4](../../docs/rfc/0004-ux.md), отчёты — [RFC-5](../../docs/rfc/0005-reporting.md)).

**Статус:** пусто. Каркас — задача 0.7.

## Правила

- API вызывается только через сгенерированный `@sfa/api-client`; ручных типов ответов API нет.
- Конфигурация визита — через `@sfa/config` (те же схемы и вычислитель условий, что и в API).
- Сводные таблицы считает сервер; AG Grid Enterprise не используем.
- От `apps/*` не зависит.

## Команды

Появятся вместе с каркасом (0.7). E2E — Playwright.
