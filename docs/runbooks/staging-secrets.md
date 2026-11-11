# Смена секретов staging

Секреты staging живут только в GitHub Environment `staging` ([ADR-0006](../adr/0006-staging-secrets.md)); деплой собирает из них `~/octosfa-staging/.env` (права `600`). Общий порядок для любого секрета:

1. Сгенерировать новое значение (`openssl rand -base64 32 | tr -d '\n/+='` для паролей; без одинарной кавычки и переводов строки).
2. Settings → Environments → `staging` → секрет → Update.
3. Actions → «Deploy staging» → Run workflow из `main` (тот же `sha`, что работает).
4. Деплой зелёный — старое значение больше не действует. Красный — он называет переменную, не значение; работает прежний релиз.

При утечке — сначала шаги ниже для утёкшего секрета, потом поиск, где он засветился (лог, чат, коммит; коммит — `git` история тоже, сообщить владельцу).

| Секрет | Что будет при смене | Особенности |
| --- | --- | --- |
| `SFA_APP_DB_PASSWORD`, `SFA_PLATFORM_DB_PASSWORD` | ничего заметного: шаг `migrate` ставит новый пароль, API и воркер перезапускаются с ним | — |
| `SFA_OWNER_DB_PASSWORD` | ничего: шаг `db-owner` ставит новый | — |
| `POSTGRES_PASSWORD` | **не меняется** в работающей базе: образ Postgres берёт его только при создании тома | менять — вручную: `dc exec -T postgres psql -U postgres -d sfa -c "ALTER ROLE postgres PASSWORD '…'"` (из блока [README](README.md); значение не в историю shell — `read -rs`), затем секрет и деплой |
| `JWT_SECRET` (≥ 32 символов) | выданные access-токены (минуты жизни) перестают действовать; админка и телефоны сами получают новые по refresh-токену, повторный вход не нужен | — |
| `DB_KEY_SECRET` | **не менять**: копии ключей БД телефонов ([ADR-0042](../adr/0042-db-key-copy.md)) станут нечитаемыми, телефон, потерявший ключ, получит пустую базу | при утечке — issue: смена только с перешифрованием копий (после MVP) |
| `PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_PASSWORD` | только для создания **первого** Platform admin; у существующего пароль не меняется | пароль существующего — командой `auth:reset-password` (`apps/api/scripts/reset-password.ts`) |
| `SSH_PRIVATE_KEY` | новый ключ деплоя | на сервере в `~deploy/.ssh/authorized_keys` добавить новый публичный ключ, обновить секрет, деплой, затем удалить старый ключ из `authorized_keys` |
| `SSH_KNOWN_HOSTS` | — | только при смене ключа хоста сервера; отпечаток сверить на самом сервере (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) |
| `SENTRY_DSN_API`, `SENTRY_DSN_ADMIN` | события идут по новому ключу | Sentry → Project Settings → Client Keys (DSN) → создать новый, обновить секрет, деплой, старый ключ отключить. DSN админки публичен по своей природе; смена нужна только при спаме событий |
| `FCM_SERVICE_ACCOUNT_JSON` | push идут с новым ключом; пока секрета нет — push выключены, приложение работает как без них | Google Cloud проекта Firebase → IAM → Service Accounts → аккаунт отправки (роль «Firebase Cloud Messaging API Admin») → Keys → Add key → JSON. Файл целиком — в секрет (переводы строк можно оставить), деплой, затем старый ключ — Delete. Проверка: `docker exec octosfa-staging-worker-1 node apps/worker/bin/send-test-push.ts --user <email>` отвечает `sent` и на телефоне «Проверка push» ([ADR-0121](../adr/0121-push-acceptance.md)), в логе воркера нет `push: FCM refused the key`, в Sentry нет `job=push.fcm_auth`. При утечке — сначала удалить утёкший ключ в Google Cloud: push встанут до нового деплоя |
| `ANTHROPIC_API_KEY` | ИИ-помощник админки ([ADR-0122](../adr/0122-help-assistant.md)) отвечает с новым ключом; пока секрета нет — кнопки помощника нет, остальная админка работает как раньше | [Anthropic Console](https://console.anthropic.com) организации компании → Settings → API keys → Create key (workspace по умолчанию; ключ показывается один раз). Лимит расходов — Settings → Limits (месячный предел организации). Секрет `ANTHROPIC_API_KEY`, деплой, затем старый ключ — Delete. Проверка: в админке у Project admin есть кнопка «AI помощник» и ответ на «как загрузить точки?»; в логе API строки `assistant.answered` с `outcome: complete`, в Sentry нет `job=assistant.answer`. При утечке — сначала удалить утёкший ключ в Console: помощник ответит «недоступен» до нового деплоя |
| `CONNECTOR_SECRET_KEY` (32 байта base64) | ключ, которым зашифрованы секреты вебхуков заказов ([ADR-0134](../adr/0134-order-connectors-webhook.md)); простой смены «обновить и деплой» нет: без прежнего ключа воркер не откроет секреты проектов | только по [connector-secret.md](connector-secret.md): прежний ключ — в `CONNECTOR_SECRET_KEY_PREVIOUS`, деплой, перешифрование, затем прежний ключ убрать |
| `SENTRY_AUTH_TOKEN` | source maps админки | Sentry → Settings → Auth Tokens: новый organization token, секрет, старый — Revoke |

## Ключ B2

`B2_KEY_ID` и `B2_APPLICATION_KEY` — пара, меняются вместе, без простоя:

1. Консоль B2 → Application Keys → Add a New Application Key: доступ только к `octosfa-staging-photos`, Read and Write (как в [infra/CLAUDE.md](../../infra/CLAUDE.md#staging)). `applicationKey` показывается один раз.
2. Обновить оба секрета, деплой. Шаг `storage-check` проверит новый ключ до выкатки.
3. После зелёного деплоя — удалить старый ключ в консоли B2.

Ссылки на загрузку, уже выданные телефонам старым ключом, перестанут работать после удаления старого ключа: телефоны запросят новые сами.

## После смены

- Проверить, что старое значение не осталось в файлах на раннере или машине владельца.
- Запись в Sentry не нужна; в лог деплоя значения не попадают (последний шаг деплоя ищет их в логе).
