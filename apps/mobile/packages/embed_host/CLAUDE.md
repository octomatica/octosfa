# embed_host

Хост-заглушка: OctoSFA как пакет `sfa` внутри чужого приложения, как в field1.pro ([ADR-0145](../../../../docs/adr/0145-legacy-embed.md) п. 1, 7). Зависит от `sfa` по пути (field1.pro — по git). Своего кода нет, только тест.

| Путь | Что |
|---|---|
| `test/embedded_resources_test.dart` | Сборка хоста: `sfaEmbedded`, иконки Lucide и ассеты под `packages/sfa/` (общие проверки — `apps/mobile/test/helpers/package_resources.dart`), иконка уведомлений хоста `SFA_NOTIFICATION_ICON` и проверка `startSfa` (`checkSfaBuild`); фоновый изолят хоста открывает `<support>/sfa` (`buildMode`) |
| `pubspec.yaml` | Как корневой `pubspec.yaml` хоста: `hooks.user_defines.sqlite3` (pub читает их только у корневого пакета) |

## Правила

- Тест идёт только с dart-define хоста: `SFA_EMBEDDED=true` и `SFA_NOTIFICATION_ICON=@drawable/ic_stat_host`. Без них тест красный — так и задумано: он проверяет сборку хоста.
- Своего `pubspec.lock` нет (`.gitignore`): перед `pub get` копируется `apps/mobile/pubspec.lock`, версии — как у приложения.
- Те же шаги — в CI (джоб `dart`) и в хуках Claude Code (`.claude/hooks/lib.mjs`: `embedHost`, `embedHostDefines`, `prepareDart`). Меняешь define — меняй во всех трёх местах и в `README.md`; `.claude/hooks/lib.test.mjs` сверяет хуки с `ci.yml`.

## Команды

```sh
cd apps/mobile/packages/embed_host
cp ../../pubspec.lock pubspec.lock
fvm flutter pub get
fvm flutter analyze
fvm flutter test --dart-define=SFA_EMBEDDED=true --dart-define=SFA_NOTIFICATION_ICON=@drawable/ic_stat_host
```
