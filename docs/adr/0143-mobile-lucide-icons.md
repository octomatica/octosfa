# ADR-0143: Иконки мобилки — Lucide версии админки своим иконочным шрифтом через одну карту `SfaIcons`

Статус: утверждён · 2026-11-12 · объём и срок (сейчас, одним PR) — решение владельца 2026-11-12; способ и правила — архитектор · RFC-4 «Визуальный стиль», [ADR-0099](0099-admin-icons.md), [ADR-0112](0112-mobile-design-system.md) · [#454](https://github.com/champion-automatica/octosfa/issues/454)

## Контекст

Владелец 2026-11-12: в мобилке иконки shadcn, как в админке, ради единого вида. Админка рисует иконки Lucide (`lucide-react` 1.53.0, ADR-0099), мобилка — Material из Flutter: около 75 разных иконок в 150 местах (42 файла), `CupertinoIcons` нигде. Анализ и сравнение экранов владелец посмотрел в треде ([страница](https://claude.ai/artifact/SQJVDZoiSzv5QMN7Pph4DV)) и выбрал «сейчас, одним PR».

Способы привезти Lucide во Flutter (проверено по pub.dev 2026-11-12):

- Свой шрифт из официального пакета `lucide-static` той же версии, что в админке: в пакете уже есть `font/lucide.ttf` и `font/codepoints.json`.
- `lucide_icons_flutter` 4.0.3 (MIT, один автор, Lucide 1.70, толщины 100–600) и `flutter_lucide` 1.71.0 (MIT, один автор): готовые, но неофициальные, и их версия Lucide не совпадает с админкой. Lucide иногда переименовывает иконки (в 1.71 — восемь), так что «та же иконка» в админке и мобилке зависела бы от чужого графика выпусков.
- SVG через `flutter_svg`: новая зависимость, иконки не берут размер и цвет из `IconTheme`, на слабых Android медленнее шрифта.
- `shadcn_ui` для Flutter: целый набор компонентов, конфликтует с дизайн-системой ADR-0112.

## Решение

1. **Шрифт Lucide версии админки.** `apps/mobile/tool/lucide.sh` берёт версию `lucide-react` из `apps/admin/package.json`, скачивает `lucide-static` той же версии (npm), кладёт `assets/fonts/Lucide.ttf` и текст лицензии ISC рядом, генерирует `lib/ui/icons/lucide.g.dart`: `Lucide.<имяВCamelCase>` для всех иконок (`circle-check` → `circleCheck`; имя-ключевое слово Dart или с цифры в начале получает `Icon`, тире между цифрами — `_`), версию `lucideVersion` и SHA-256 шрифта. Шрифт объявлен в `pubspec.yaml` (`family: Lucide`). Release-сборка Flutter оставляет в шрифте только использованные глифы (icon tree shaking), приложение вырастает на единицы килобайт; иконки офлайн, цвет и размер — из `IconTheme`, тёмная тема без отдельной работы. Новых пакетов Dart нет.
2. **Одна карта `SfaIcons`** (`lib/ui/icons/sfa_icons.dart`, экспорт из `ui/tokens/tokens.dart`): иконки по смыслу — `myDay`, `outlets`, `orders`, `done`, `next`, `delete` и т. д. Где у админки есть то же значение, картинка та же, что в `apps/admin/src/components/icons.ts`: «Заказы» — `shopping-cart`, «Чаты» — `message-circle`, «Задачи» — `clipboard-list`, статусы — `circle-dashed`/`circle-check`/`circle-x`/`circle-alert`, «Удалить» — `trash-2`, «Нет сети» — `wifi-off`. Новый статус «в процессе» — `circle-ellipsis`. Одно осознанное расхождение: «просрочена» у задачи супервайзера — `triangle-alert` (`SfaStatus.warning`), а не `circle-alert`, как в админке: в мобилке `circle-alert` означает ошибку (отказ сервера, сбой фото).
3. **Тест `test/ui/icons_test.dart`:** в `lib/` вне `lib/ui/icons/` нет `Icons.`, `CupertinoIcons.` и `Lucide.`; `lucideVersion` равна версии `lucide-react` админки (админка обновила Lucide — тест красный, пока не запущен `tool/lucide.sh`); SHA-256 файла шрифта равна сгенерированной; кнопка «Назад» в шапке — Lucide на обеих платформах.
4. **Что по-платформенному.** «Назад» в шапке — через `ActionIconThemeData` темы: на iOS `chevron-left`, на Android `arrow-left` (как раньше делал Material); «Закрыть» — `x`. «Поделиться» — `SfaIcons.share(platform)`: на iOS `share`, на Android `share-2` (как `Icons.adaptive.share`). Кнопка меню «⋯» (`PopupMenuButton`) рисует по умолчанию Material-иконку, поэтому у каждой — `icon: SfaIcons.more(platform)`: на iOS `ellipsis`, на Android `ellipsis-vertical`; у выпадающего списка (`DropdownButtonFormField`) — `SfaIcons.expand`. Это тоже проверяет тест п. 3. Жест «назад», клавиатура, выбор даты и времени, системное «Поделиться», камера, разрешения и уведомления рисует ОС, их не трогаем. Галочка чекбокса и переключатели рисует виджет, не иконка.
5. **Без заливок.** У Lucide нет залитых вариантов, поэтому у вкладок нижнего меню нет отдельной `selectedIcon`: выбранную вкладку показывает светлая капсула `FloatingNavigationBar` (ADR-0112 п. 6). Толщина линии — 2 на сетке 24, как у Lucide по умолчанию; размеры иконок прежние (`SfaSize.icon` 24, `iconSmall` 18).

## Последствия

- Админка и мобилка в одном наборе иконок одной версии. Обновление Lucide: правка версии `lucide-react` в админке, затем `apps/mobile/tool/lucide.sh` и коммит шрифта и `lucide.g.dart` в том же PR (тест не даст разъехаться).
- Новый экран мобилки берёт иконки только из `SfaIcons`; нужной нет — добавляется строка в карту, по возможности с картинкой из `icons.ts` админки.
- `uses-material-design: true` остаётся: Material-виджеты внутри (выпадающие списки, пикеры) рисуют свои служебные иконки.
- Пользователи видят другие иконки во всём приложении; строка в `CHANGELOG.md`.
- ADR-0099 («мобилку решение не затрагивает») дополнен этим решением.
