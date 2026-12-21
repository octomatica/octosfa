# Иконка OctoSFA

Иконка самого продукта: мобильное приложение, админка, README и документация. Брендинг клиентов (логотип и цвета тенанта, issue #41) — отдельная задача после MVP, эти файлы её не касаются.

![Превью](preview.png)

## Файлы

| Файл | Что |
| --- | --- |
| `octosfa.svg` | **Исходник**, 1024 × 1024. Единственный файл, который правится руками |
| `octosfa-rounded.svg` | Скруглённая плитка для README и docs (её же копии — favicon и логотип админки) |
| `preview.png` | Как выглядит результат на всех платформах |
| `octomatica-octopus.html` | Исходник живого цифрового осьминога с octomatica.io (Canvas 2D, один файл). Ссылка для порта: мобилка — `apps/mobile/lib/ui/octopus/` (Dart, #143). Цвета в порте — токены темы приложения (`SfaColors`) |

Всё остальное генерируется командой из корня репозитория и коммитится:

```sh
pnpm install
pnpm --filter @sfa/admin exec playwright install chromium   # один раз; или CHROMIUM_PATH=<свой Chromium>
pnpm brand                                                   # node scripts/brand/generate.mjs
node --test scripts/brand/*.test.mjs                          # размеры и форматы результата
```

Скрипт рисует SVG в Chromium (Playwright из e2e админки, новых зависимостей нет), список файлов и размеров — `scripts/brand/targets.mjs`.

## Как устроен исходник

Фон — первый элемент группы, обрезанной по холсту (`clip-path`). Осьминог нарисован целиком и выходит за нижний и левый край холста; в квадратной иконке эта часть обрезается, так и задумано. Генератор опирается на это:

- **полная иконка** — как в исходнике (iOS, apple-touch-icon); iOS сам скругляет углы, PNG без альфа-канала (иначе App Store не примет);
- **плитка** — то же со скруглением 230/1024 (README, favicon, логотип админки, старая иконка Android);
- **знак** — без фона и без обрезки, весь осьминог с меткой (splash-экраны, слой adaptive icon Android).

Если исходник выгружен из Figma заново, структура должна сохраниться: фон первым элементом в `<g clip-path>`, дырка в метке — последний белый `<circle>` (для монохромной иконки).

## Платформы

- **Android.** Adaptive icon (`mipmap-anydpi-v26/ic_launcher.xml`): фон — цвет `ic_launcher_background`, передний слой — знак в масштабе `ADAPTIVE_SCALE` = 0,89, чтобы метка не обрезалась круглой маской лаунчера; монохромный слой — для тематических иконок Android 13+. Splash до Android 12 — `launch_background.xml` (знак на тёмном фоне), с 12 — системный splash из иконки на `splash_background` (`values-v31`).
- **iOS.** `AppIcon.appiconset` — все размеры из его `Contents.json`; launch screen — знак на тёмном фоне (`LaunchScreen.storyboard`).
- **Staging** (`io.octomatica.sfa.staging`) — та же иконка на оранжевом фоне `#C2410C`, чтобы на телефоне не путать со сборкой production: Android — `src/staging/res`, iOS — `AppIcon-Staging` в конфигурациях `*-staging`.
- **Админка.** `public/favicon.svg`, `public/apple-touch-icon.png`, `src/assets/octosfa-logo.svg` (шапка и страница входа). Staging-админка (`staging.sfa.octomatica.io`) — favicon и apple-touch-icon на том же оранжевом `#C2410C` (`public/favicon-staging.svg`, `public/apple-touch-icon-staging.png`): их подставляет в `index.html` плагин `apps/admin/env-icons.ts`, когда образ собирается с `VITE_SENTRY_ENVIRONMENT=staging` (так его собирает `deploy-server.yml`). Production, dev и e2e — обычные иконки; логотип в шапке один для всех.

Цвета: фон `#09103E`, метка `#484BF2` (из исходника).
