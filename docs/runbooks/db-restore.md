# Бэкап базы production: проверка и восстановление

[ADR-0144](../adr/0144-pilot-production.md) п. 5. Каждую ночь в 01:30 UTC (и перед миграциями каждой выкатки) сервер production снимает `pg_dump` базы `sfa`, шифрует его открытым ключом age и кладёт в приватный бакет B2 `octosfa-prod-backups` как `db/sfa-<дата>T<время>Z.dump.age`. Каждая версия дампа заблокирована Object Lock (Governance) на 30 дней от загрузки, затем правило бакета её скрывает и через сутки удаляет. Ключ сервера (Write Only) дампы не читает, удалить их или снять блокировку не может; но может загрузить новую версию под тем же именем или скрыть файл. Поэтому после взлома сервера ищите нужный дамп среди всех версий в консоли B2 (Browse Files → показать все версии и скрытые файлы): в течение 30 дней прежние версии на месте. Расшифровать дамп может только владелец закрытым ключом age.

Когда открывать:
- **раз в месяц** и сразу после первой настройки — проверочное восстановление (раздел 2);
- письмо Sentry о мониторе `db-backup` — раздел 1;
- база потеряна или испорчена (сервер умер, удалили лишнее) — раздел 3.

Что нужно на своей машине: файл закрытого ключа age (ниже — `~/.config/octosfa/backup-age.key`, права `600`), программа `age` (`brew install age` или `apt install age`), SSH-доступ под `deploy` к серверу production (ключ деплоя `~/.config/octosfa/production/deploy-key`, [README](../../infra/production/README.md), шаг 0). Расшифрованный дамп содержит персональные данные клиента: команды ниже расшифровывают его прямо в поток на сервер и не сохраняют на вашей машине.

Общее для команд на сервере (под `deploy`; при каждом входе — `PG` и `DOCKER_HOST` ниже используются во всех разделах):

```sh
export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock
cd ~/octosfa-production
PG=octosfa-production-postgres-1
```

## 1. Письмо о мониторе `db-backup`

| Письмо | Что случилось | Что делать |
| --- | --- | --- |
| missed check-in | бэкап не запускался больше суток: таймер выключен или сервер лежал | `systemctl --user list-timers octosfa-backup.timer` — таймер есть и следующий запуск назначен; нет — перезапустить деплой production (он ставит таймер заново) |
| failed check-in | запуск был, но упал | `journalctl --user -u octosfa-backup.service -n 50` — строка `[backup] ERROR: …` называет причину |

Причины `ERROR`:
- `upload to the backup bucket … failed` — ключ `BACKUP_B2_*` неверный, отозван или не на этот бакет, бакета нет, B2 недоступен. Проверьте ключ в B2 (Application Keys: доступ только к `octosfa-prod-backups`, тип Write Only), обновите секреты в Environment `production` и перезапустите деплой;
- `pg_dump or encryption failed` — Postgres не отвечает или кончилось место (`df -h`); `docker logs $PG --tail 50`;
- `no running postgres container` — база остановлена: `docker ps -a`. Перед деплоем это тоже ошибка (кроме самого первого деплоя): деплой остановлен до изменений, поднимите Postgres (`dc up -d postgres`) и запустите деплой снова;
- `… must have mode 600` / `does not exist` — env-файл испорчен: перезапустите деплой.

После исправления запустите бэкап руками и убедитесь, что он прошёл:

```sh
systemctl --user start octosfa-backup.service
journalctl --user -u octosfa-backup.service -n 5     # [backup] uploaded db/sfa-….dump.age …
cat ~/octosfa-production/backup.last                 # время, имя объекта, размер последнего успешного
```

## 2. Проверочное восстановление (в отдельную базу)

Рабочую базу `sfa` не трогает: дамп восстанавливается рядом, в базу `sfa_restore_check` того же Postgres, сверяется и удаляется. Занимает несколько минут.

1. **Скачайте последний дамп.** Файл зашифрован, его можно держать на своей машине. Ключ бэкапов сервера только пишет — скачивает ваш основной вход в B2 (или ключ с доступом «All»).
   - Консоль B2 → Buckets → `octosfa-prod-backups` → Browse Files → `db/` → самый новый файл → Download.
   - Или [`b2` CLI](https://www.backblaze.com/docs/cloud-storage-command-line-interface) (версии 4+), в отдельном каталоге:

     ```sh
     b2 account authorize                                    # спросит keyID и applicationKey
     mkdir -p ~/octosfa-restore && cd ~/octosfa-restore
     b2 ls b2://octosfa-prod-backups/db/                     # дампы по времени, новые — последними
     F=$(b2 ls b2://octosfa-prod-backups/db/ | sort | tail -1)   # или нужный: F=db/sfa-<дата>.dump.age
     b2 file download "b2://octosfa-prod-backups/$F" "./${F#db/}"
     b2 account clear
     ```

     Скрытые правилом и прежние версии (раздел 3) — `b2 ls --versions b2://octosfa-prod-backups/db/`; конкретную версию — `b2 file download b2id://<fileId> <файл>`.

   После проверки удалите локальную копию (`rm -r ~/octosfa-restore`).
2. **Восстановите в отдельную базу** (на своей машине, в каталоге с файлом; `<IP>` — адрес сервера):

   ```sh
   age --decrypt --identity ~/.config/octosfa/backup-age.key sfa-<дата>.dump.age |
     ssh -i ~/.config/octosfa/production/deploy-key deploy@<IP> 'export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock
       docker exec octosfa-production-postgres-1 createdb -U postgres sfa_restore_check &&
       docker exec -i octosfa-production-postgres-1 pg_restore -U postgres -d sfa_restore_check --exit-on-error'
   ```

   Ошибка `database "sfa_restore_check" already exists` — прошлую проверку не убрали: шаг 4, затем снова шаг 2. Ошибка `age: no identity matched` — не тот ключ: этот дамп зашифрован другим открытым ключом (сверьте `BACKUP_AGE_RECIPIENT` в Environment с `age-keygen -y ~/.config/octosfa/backup-age.key`).
3. **Сверьте** (на сервере): число строк в основных таблицах и последняя миграция должны совпасть с рабочей базой — с поправкой на то, что пришло после снятия дампа (у рабочей базы может быть больше).

   ```sh
   for db in sfa sfa_restore_check; do
     docker exec $PG psql -U postgres -d $db -tAc "SELECT '$db',
       (SELECT count(*) FROM public.tenant), (SELECT count(*) FROM public.\"user\"),
       (SELECT count(*) FROM public.visit), (SELECT count(*) FROM public.photo),
       (SELECT max(created_at) FROM drizzle.__drizzle_migrations),
       (SELECT count(*) FROM pg_policies)"
   done
   ```

   Пустые таблицы или `0` политик в `sfa_restore_check` — дамп неполный: не удаляйте его и разберитесь (issue с меткой `sensitive`).
4. **Удалите проверочную базу:**

   ```sh
   docker exec $PG dropdb -U postgres sfa_restore_check
   ```

Запишите дату проверки (например, в календарь владельца): если проверке больше месяца — пора повторить.

## 3. Аварийное восстановление

Порядок: сервер готов → деплой создаёт пустую базу и роли → приложение останавливается → база заменяется дампом → деплой ещё раз. Данные после снятия дампа (до суток) пропадут на сервере; телефоны досылают свои неотправленные визиты сами (outbox), а то, что телефоны уже отправили, вернуть нельзя.

1. **Сервер.** Если старый жив — работайте на нём. Если нет — новый по [infra/production/README.md](../../infra/production/README.md) шаги 1–4 (новый отдельный VPS — по исходным шагам Vultr в истории этого файла и ADR-0144 п. 1). Снимков диска у общего сервера легаси нет ([дополнение ADR-0144 от 2026-12-19](../adr/0144-pilot-production.md#дополнение-2026-12-19-общий-сервер-легаси-вместо-своего-vps)): база — только из дампа. Новому серверу — новые `SSH_HOST` и `SSH_KNOWN_HOSTS` в Environment `production`; DNS — на новый IP. Секреты Environment не меняйте: `DB_KEY_SECRET` и пароли ролей должны остаться прежними.
2. **Деплой** тот же коммит, что работал (Actions → «Deploy production» → sha). На новом сервере он создаст пустую базу, роли `sfa_owner`, `sfa_app`, `sfa_platform` и первого Platform admin.
3. **Остановите приложение и таймер бэкапа** (на сервере). Таймер — чтобы ночной запуск не снял дамп наполовину восстановленной базы:

   ```sh
   systemctl --user stop octosfa-backup.timer
   REL=$(cat current)
   export API_IMAGE=octosfa-api:$REL ADMIN_IMAGE=octosfa-admin:$REL
   dc() { docker compose -p octosfa-production --env-file .env -f "releases/$REL/compose.yaml" "$@"; }
   dc stop api worker admin
   ```

4. **Замените базу дампом.** Скачайте нужный дамп (раздел 2, шаг 1), затем на своей машине:

   ```sh
   age --decrypt --identity ~/.config/octosfa/backup-age.key sfa-<дата>.dump.age |
     ssh -i ~/.config/octosfa/production/deploy-key deploy@<IP> 'export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock; PG=octosfa-production-postgres-1
       docker exec $PG dropdb -U postgres --force sfa &&
       docker exec $PG createdb -U postgres -O sfa_owner sfa &&
       docker exec -i $PG pg_restore -U postgres -d sfa --exit-on-error'
   ```

   `dropdb` необратим: на живом сервере сначала сделайте свежий бэкап (`systemctl --user start octosfa-backup.service`), если база ещё читается.
5. **Деплой ещё раз** (тот же sha): перед миграциями он снимет бэкап уже восстановленной базы, `migrate` применит миграции новее дампа, если они есть, и вернёт пароли ролей, затем запустятся API, воркер и админка с проверками S0-S4. Деплой ставит таймер бэкапа заново и включает его; проверьте: `systemctl --user list-timers octosfa-backup.timer`. Воркер сам догонит витрины по `rpt_outbox`; если отчёты расходятся с данными — перестройте их (`rebuild-reports --all`, [infra/CLAUDE.md](../../infra/CLAUDE.md#staging)).
6. **Проверьте:** вход Platform admin, проект клиента, последние визиты в отчёте; затем раздел 2 на свежем ночном дампе через сутки.

Фото дамп не содержит: они в бакете `octosfa-prod-photos` и восстановления не требуют.

## Ключ age

- Создаётся один раз на своей машине: `age-keygen -pq=false -o ~/.config/octosfa/backup-age.key` (`age` 1.4+; без флага — постквантовый `age1pq1…`, который `age` сервера не знает) (печатает `Public key: age1…` — это `BACKUP_AGE_RECIPIENT`), `chmod 600`.
- Храните в двух местах: менеджер паролей и офлайн-копия (флешка в сейфе). На сервер и в GitHub закрытый ключ не кладётся.
- Потерян ключ — все дампы в бакете нечитаемы. Сразу создайте новую пару, замените `BACKUP_AGE_RECIPIENT` в Environment `production`, перезапустите деплой (он снимет первый дамп новым ключом) и проверьте его по разделу 2.
- Утёк закрытый ключ — то же самое, плюс подумайте, у кого мог оказаться доступ к бакету (ключи B2 с правом чтения).
