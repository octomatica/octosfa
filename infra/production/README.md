# Production для пилота: развёртывание по шагам

Инструкция для владельца. Решение и его границы — [ADR-0144](../../docs/adr/0144-pilot-production.md): общий сервер легаси-бэкенда `champ` ([дополнение 2026-12-19](../../docs/adr/0144-pilot-production.md#дополнение-2026-12-19-общий-сервер-легаси-вместо-своего-vps); исходно — отдельный VPS Vultr), всё устроено как на staging (rootless Docker пользователя `deploy`, nginx и сертификат на сервере, те же скрипты деплоя и проверки), плюс ежедневный зашифрованный бэкап базы. Полный production (управляемая база с восстановлением на момент времени, инфраструктура кодом, деплой без простоя) — [#271](https://github.com/champion-automatica/octosfa/issues/271), после пилота.

Чем отличается от staging:
- свой сервер (общий с легаси, не со staging), домены `sfa.octomatica.io` (админка) и `api.sfa.octomatica.io` (API);
- свой GitHub Environment `production` со своими паролями и ключами — **ничего не копируйте со staging**;
- деплой **только вручную**: Actions → «Deploy production» → нужный коммит `main` → Run (подтверждения ревьюера нет: на тарифе организации оно платное, [дополнение ADR-0144 от 2026-12-21](../../docs/adr/0144-pilot-production.md#дополнение-2026-12-21-без-обязательного-ревьюера)). Сам по себе production не обновляется;
- перед каждым деплоем и каждую ночь — бэкап базы в отдельный бакет B2;
- ИИ-помощник выключен (`ANTHROPIC_API_KEY` не задаётся), демо-данные не заводятся.

Делайте шаги по порядку. Где нужен «свой компьютер» — это ваш ноутбук с клоном репозитория (команды из его корня). Значения секретов никуда не вставляйте, кроме полей GitHub и менеджера паролей.

## Статус

- [x] Сервер, домены `sfa.octomatica.io` (админка) и `api.sfa.octomatica.io` (API) — готово.
- Сервер — `champ`, общий с легаси-бэкендом: Ubuntu 22.04, Docker из пакета Ubuntu `docker.io` (на нём работают Appwrite и другие сервисы), nginx и certbot с сайтами легаси, `ufw` включён, вход по паролю выключен.
- Вход на сервер production: `ssh webmaster@77.105.182.45` (`<IP>` в шагах ниже — `77.105.182.45`).
- [x] Пользователь `deploy` создан.

## 0. Подготовьте на своём компьютере

```sh
mkdir -p ~/.config/octosfa/production && chmod 700 ~/.config/octosfa ~/.config/octosfa/production
cd ~/.config/octosfa/production
ssh-keygen -t ed25519 -N '' -C octosfa-production-deploy -f deploy-key   # ключ деплоя: deploy-key (закрытый), deploy-key.pub
age-keygen -pq=false -o ~/.config/octosfa/backup-age.key && chmod 600 ~/.config/octosfa/backup-age.key   # ключ бэкапов (brew install age)
```

`-pq=false` обязателен в `age` 1.4+: без него `age-keygen` делает постквантовый ключ `age1pq1…` (около 2000 символов), а `age` 1.0 на сервере (Ubuntu 22.04) его не знает, и `make-env.sh` откажет. Старый `age` флага не знает — там просто `age-keygen -o …`. Открытый ключ должен быть 62 символа: `age-keygen -y ~/.config/octosfa/backup-age.key | wc -c` → 63 (с переводом строки).

`age-keygen` печатает строку `Public key: age1…` — это открытый ключ бэкапов, он понадобится в шаге 8 (`BACKUP_AGE_RECIPIENT`). Его можно получить ещё раз: `age-keygen -y ~/.config/octosfa/backup-age.key`.

**Закрытый ключ `backup-age.key` — единственный способ прочитать бэкапы.** Сразу положите его копию в менеджер паролей и вторую — офлайн (флешка). На сервер и в GitHub он не попадает. Потеряете — бэкапы станут бесполезны ([runbook](../../docs/runbooks/db-restore.md#ключ-age)).

## 1. Общий сервер: что не трогать и что проверить

Сервер уже есть и обслуживает легаси. Поэтому на нём **не выполняйте** общесерверное: `apt-get full-upgrade`, включение и правила `ufw`, настройки `sshd`, установку или замену Docker (`docker.io` не заменять на `docker-ce`, не останавливать `docker.service`), удаление `/etc/nginx/sites-enabled/default` — в нём сайты легаси. Всё OctoSFA живёт под пользователем `deploy`, в его rootless Docker, и в одном своём файле nginx.

Проверьте один раз (под `webmaster`):

```sh
sudo ufw status | grep -E '^(22|80|443|OpenSSH|Nginx)'    # 22 открыт всем: деплой идёт с меняющихся адресов GitHub; 80 и 443 — тоже
sudo ss -ltn | grep -E ':(8091|8092)\b'                   # пусто: порты API и админки свободны
dpkg-query -W docker.io docker-compose-v2                 # Docker и плагин compose из Ubuntu
```

Если 22 закрыт для всех адресов — решайте с тем, кто ведёт сервер: деплою нужен SSH с серверов GitHub. Порт занят — возьмите другой выше 1024 и используйте его в шагах 4 и 8.

Снимков диска (как у Vultr) у этого сервера нет: восстановление — только из бэкапа базы в B2 (шаг 5, [runbook](../../docs/runbooks/db-restore.md)).

## 2. DNS

В DNS домена `octomatica.io` создайте записи (TTL 300), у обоих провайдеров (ниже):

| Имя | Тип | Значение |
| --- | --- | --- |
| `sfa` | A | `<IP>` |
| `api.sfa` | A | `<IP>` |
| (если включён IPv6) `sfa`, `api.sfa` | AAAA | IPv6 сервера |

Домен `octomatica.io` обслуживают **два DNS-провайдера сразу**: регистратор указывает серверы имён Vultr (`ns1`/`ns2.vultr.com`) и Selectel (`a`–`d.ns.selectel.ru`), у каждого своя копия зоны. Записи добавляйте **в обеих панелях**, иначе примерно 2 запроса из 3 получат «имени нет» (NXDOMAIN), и Let's Encrypt откажет в сертификате (`secondary validation: NXDOMAIN`).

Проверка — у каждого провайдера, а не через свой резолвер (он может попасть на того, где записи есть):

```sh
dig +short @ns1.vultr.com sfa.octomatica.io api.sfa.octomatica.io       # дважды <IP>
dig +short @a.ns.selectel.ru sfa.octomatica.io api.sfa.octomatica.io    # дважды <IP>
```

## 3. Подготовка сервера (`webmaster` через `sudo`, один раз)

Скопируйте файлы со своего компьютера, войдите своим пользователем `webmaster` и станьте `root` через `sudo`:

```sh
scp infra/staging/server/setup-root.sh infra/staging/check-server.sh infra/staging/nginx/octosfa.conf \
  ~/.config/octosfa/production/deploy-key.pub webmaster@<IP>:~/
ssh webmaster@<IP>
sudo mv ~/setup-root.sh ~/check-server.sh ~/octosfa.conf ~/deploy-key.pub /root/
sudo -i
```

Дальше всё на сервере под `root` (в оболочке `sudo -i`). Только своё: пакеты, которых не хватает бэкапу и шаблону nginx, ключ и скрипт пользователя `deploy`, его rootless Docker.

```sh
# age (бэкапы), envsubst (шаблон nginx), jq, curl, openssl; nginx и certbot уже стоят.
# --no-upgrade: уже установленные (curl, openssl) не обновляются, ставятся только недостающие.
apt-get update && apt-get -y install --no-upgrade age gettext-base curl jq openssl

# Пользователь деплоя уже создан (без пароля, без sudo). Ключ деплоя и скрипт проверки — повторять безопасно:
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
install -m 600 -o deploy -g deploy /root/deploy-key.pub /home/deploy/.ssh/authorized_keys
install -m 755 -o deploy -g deploy /root/check-server.sh /home/deploy/check-server.sh

# Rootless Docker пользователя deploy, linger, лимит памяти и CPU (3 ГБ и 2 ядра из 10)
bash /root/setup-root.sh deploy 3G 200%
```

`authorized_keys` перезаписывается: в нём останется только ключ деплоя. Если у `deploy` там есть другие нужные ключи — вместо этой строки допишите ключ: `cat /root/deploy-key.pub >> /home/deploy/.ssh/authorized_keys`.

`setup-root.sh` тот же, что у staging ([staging/README.md](../staging/README.md#1-пользователь-и-docker-root)), с отличием для `docker.io`: пакета rootless extras у Ubuntu нет, поэтому скрипт скачивает официальный архив Docker `docker-rootless-extras-<версия>.tgz` той же версии, что `dockerd`, и кладёт файлы в `/usr/bin` рядом с `dockerd` (в выводе — `sha256 of the archive: …`). `docker.io` не трогает и не закрепляет. Системный Docker и его контейнеры продолжают работать. Повторный запуск безопасен.

Проверка со своего компьютера (заодно проверяет ключ деплоя):

```sh
ssh -i ~/.config/octosfa/production/deploy-key deploy@<IP> 'bash check-server.sh'
```

Ожидается `[check-server] ok: rootless Docker, linger, user-<uid>.slice memory limit … bytes, CPU …`.

Отпечаток ключа сервера для GitHub (шаг 8) — **на сервере** под `root` (`sudo -i`): `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Запишите его.

## 4. Сертификат и nginx

1. Сертификат Let's Encrypt на оба имени, под `root` (`sudo -i`; DNS из шага 2 уже должен отвечать):

   ```sh
   certbot certonly --nginx -d sfa.octomatica.io -d api.sfa.octomatica.io -m <ваш email> --agree-tos -n
   ```

   Сертификат ляжет в `/etc/letsencrypt/live/sfa.octomatica.io/`, продление — сам (`systemctl list-timers certbot.timer`; проверка `certbot renew --dry-run`).
2. Конфиг из шаблона (порты `8091`/`8092` — те же, что вы запишете в `API_LOCAL_PORT`/`ADMIN_LOCAL_PORT` в шаге 8; любые свободные выше 1024). Конфиги сайтов этого сервера лежат в `/home/webmaster/nginx/` по одному на домен: `nginx.conf` подключает их строкой `include /home/webmaster/nginx/*.conf;`. Наш — туда же, симлинк в `sites-enabled` не нужен. Под `webmaster` (не в `sudo -i`):

   ```sh
   sudo cat /root/octosfa.conf | ADMIN_HOST=sfa.octomatica.io API_HOST=api.sfa.octomatica.io \
     API_LOCAL_PORT=8091 ADMIN_LOCAL_PORT=8092 \
     envsubst '${ADMIN_HOST} ${API_HOST} ${API_LOCAL_PORT} ${ADMIN_LOCAL_PORT}' \
     > ~/nginx/sfa.octomatica.io.conf
   sudo nginx -t && sudo systemctl reload nginx
   ```

   `sites-enabled/default` **не удаляйте** и не кладите туда второй экземпляр конфига: nginx загрузит его дважды (`conflicting server name`). Если `nginx -t` пишет `duplicate listen options for [::]:443` (у другого сайта появился `ipv6only=on`), уберите `ipv6only=on` из своего файла: `sed -i 's/ ipv6only=on//' ~/nginx/sfa.octomatica.io.conf`, затем снова `sudo nginx -t`. Пока `nginx -t` не прошёл, nginx не перезагружается и сайты легаси работают как прежде.

   До первого деплоя сайты отвечают 502 — это нормально. Что в шаблоне и зачем (WebSocket чатов, лимит файлов) — [staging/README.md](../staging/README.md#3-порты-и-nginx-root), всё то же.

## 5. Backblaze B2: два бакета и два ключа

Тот же аккаунт B2, что у staging (регион EU Central). Ключи — новые, только для production. Два способа, результат одинаковый: CLI (быстрее, ниже) или консоль B2 (за ним). Что задают правила и ключи и почему — в описании консоли.

### Через CLI

Нужен [`b2` CLI](https://www.backblaze.com/docs/cloud-storage-command-line-interface) версии 4+ (`brew install b2-tools` или `pip install b2`) и ключ с правом создавать бакеты и ключи: основной вход или Application Key с доступом «All» (`b2 account authorize`). Со своего компьютера, из корня репозитория:

```sh
b2 account authorize                    # спросит keyID и applicationKey
b2 bucket list | grep octosfa-prod      # пусто: бакетов production ещё нет

# Бакет фото: Private, SSE-B2, без Object Lock; правила — «Keep only the last version» и exports/ через 7 дней
b2 bucket create --default-server-side-encryption SSE-B2 \
  --lifecycle-rule '{"fileNamePrefix":"","daysFromUploadingToHiding":null,"daysFromHidingToDeleting":1}' \
  --lifecycle-rule '{"fileNamePrefix":"exports/","daysFromUploadingToHiding":7,"daysFromHidingToDeleting":1}' \
  octosfa-prod-photos allPrivate
infra/staging/b2-lifecycle.sh octosfa-prod-photos     # сухой прогон: «already set»

# Бакет бэкапов: Object Lock включается только при создании; блокировка Governance на 30 дней; правило 30/1
b2 bucket create --file-lock-enabled --default-server-side-encryption SSE-B2 \
  --lifecycle-rule '{"fileNamePrefix":"","daysFromUploadingToHiding":30,"daysFromHidingToDeleting":1}' \
  octosfa-prod-backups allPrivate
b2 bucket update --default-retention-mode governance --default-retention-period "30 days" octosfa-prod-backups
b2 bucket get octosfa-prod-backups      # file lock включён, retention governance 30 days, одно правило, SSE-B2
```

Имена бакетов B2 уникальны на весь B2: если `bucket create` отвечает, что имя занято, возьмите другое и запишите его в `B2_BUCKET_PHOTOS` / `B2_BUCKET_BACKUPS` (шаг 8).

Ключи. Каждый `key create` печатает `keyID` и `applicationKey` **один раз** — сразу в менеджер паролей, затем в шаг 8; больше никуда не вставляйте.

```sh
# Ключ фото → B2_KEY_ID, B2_APPLICATION_KEY (как «Read and Write» staging; deleteFiles нужен API, ADR-0020)
b2 key create --bucket octosfa-prod-photos octosfa-prod-photos \
  listBuckets,readBuckets,listFiles,readFiles,writeFiles,deleteFiles
# Ключ бэкапов → BACKUP_B2_KEY_ID, BACKUP_B2_APPLICATION_KEY: только запись (listBuckets — лишь имена бакетов)
b2 key create --bucket octosfa-prod-backups octosfa-prod-backup-writer listBuckets,writeFiles

b2 account clear                        # не оставлять ключ с полными правами на компьютере
```

Endpoint и регион для шага 8 — от аккаунта: `b2 account get | jq -r .s3endpoint` (до `account clear`) печатает `https://s3.eu-central-003.backblazeb2.com` → `B2_S3_ENDPOINT`, регион `eu-central-003` → `B2_REGION`. Сам `b2 account get` целиком не печатайте: в нём токен сессии.

### Через консоль B2

**Бакет фото `octosfa-prod-photos`.** Buckets → Create a Bucket: Private, Default Encryption — Enable (SSE-B2), Object Lock — Disable. Затем Lifecycle Settings → «Use custom lifecycle rules», два правила (как у staging, [infra/CLAUDE.md](../CLAUDE.md#выгрузки-правило-жизненного-цикла-exports)):

| File Path | Days Till Hide | Days Till Delete |
| --- | --- | --- |
| *(пусто)* | *(пусто)* | 1 |
| `exports/` | 7 | 1 |

Или скриптом: `infra/staging/b2-lifecycle.sh octosfa-prod-photos`, затем с `--apply`. Ключ: Application Keys → Add a New Application Key: имя `octosfa-prod-photos`, «Allow access to Bucket(s)» — только `octosfa-prod-photos`, Type of Access — Read and Write. B2 покажет `keyID` и `applicationKey` один раз — сразу в шаг 8 (`B2_KEY_ID`, `B2_APPLICATION_KEY`). Endpoint бакета (вкладка бакета, вида `s3.eu-central-003.backblazeb2.com`) — для `B2_S3_ENDPOINT` с `https://` и `B2_REGION` (`eu-central-003`).

**Бакет бэкапов `octosfa-prod-backups`.** Create a Bucket: Private, Default Encryption — Enable, **Object Lock — Enable**. Затем в настройках бакета Object Lock → Default Retention Policy: режим **Governance**, срок **30 дней** (каждый новый дамп нельзя удалить 30 дней). Режим Compliance не выбирайте: в нём дамп до срока не удалите и вы сами, даже по запросу GDPR. Lifecycle Settings → «Use custom lifecycle rules», одно правило:

| File Path | Days Till Hide | Days Till Delete |
| --- | --- | --- |
| *(пусто)* | 30 | 1 |

Правило скрывает дамп через 30 дней и удаляет через сутки после этого, когда блокировка уже снята: каждый дамп живёт 31–32 дня. Ключ: Add a New Application Key: имя `octosfa-prod-backup-writer`, доступ — только `octosfa-prod-backups`, Type of Access — **Write Only**. `keyID` и `applicationKey` → шаг 8 (`BACKUP_B2_KEY_ID`, `BACKUP_B2_APPLICATION_KEY`).

Что этот ключ может и чего не может. Дампы он не читает, удалить их или снять блокировку не может. Но он может загрузить файл под тем же именем (новая версия) и скрыть файл. Поэтому взломщик сервера может засорить бакет, а уничтожить уже снятые дампы не сможет: каждая версия заблокирована на 30 дней от загрузки. Скрытые и прежние версии видны в консоли B2 (Browse Files → «Show all versions» / скрытые файлы) и скачиваются оттуда. Ваш основной вход в B2 может снять блокировку Governance, если дамп нужно удалить раньше (например, по запросу GDPR).

Если ключ создан в консоли и первый бэкап (шаг 9) падает с `upload to the backup bucket … failed` при верных значениях — пересоздайте ключ через CLI с правом видеть список бакетов (имена бакетов, не файлы): `b2 key create --bucket octosfa-prod-backups octosfa-prod-backup-writer listBuckets,writeFiles`.

## 6. Sentry

Те же проекты, что у staging (API и админка); события production помечаются окружением `production`.

1. **Свои ключи DSN.** Settings → Projects → API → Client Keys (DSN) → Generate New Key, имя `production` → DSN → `SENTRY_DSN_API`. То же в проекте админки → `SENTRY_DSN_ADMIN`. Отдельный ключ можно отключить, не задевая staging.
2. **Токен source maps (необязательно).** Settings → Auth Tokens (Organization Tokens) → Create New Token, имя `octosfa-production-sourcemaps` → `SENTRY_AUTH_TOKEN`; `SENTRY_ORG` и `SENTRY_PROJECT_ADMIN` — как у staging.
3. **План — бесплатный Developer** (решение 2026-12-01, [ADR-0144](../../docs/adr/0144-pilot-production.md#дополнение-2026-12-01)): одна проверка доступности и один монитор cron. Проверку доступности переносим со staging на production: Insights → Uptime → монитор staging (`https://api.staging.sfa.octomatica.io/health`) → Delete, затем новый для `https://api.sfa.octomatica.io/health` (шаг 4). Монитор cron занят `worker` (один на оба окружения), поэтому монитора `db-backup` нет: бэкап работает и без него, а вы раз в неделю смотрите на сервере `cat ~/octosfa-production/backup.last` (время последнего удачного бэкапа, не старше суток) или `journalctl --user -u octosfa-backup.service -n 5`. Staging остаётся без проверки доступности: о его падении скажут ошибки API и монитор `worker`.
4. **Алерты** — по [docs/runbooks/sentry-alerts.md](../../docs/runbooks/sentry-alerts.md) с окружением `production` и адресом `https://api.sfa.octomatica.io/health`; имена правил — `production: new issue`, `production: threshold`. Монитор `worker` получит окружение `production` после первого деплоя — в нём включите Notify для `production`. Если монитор `db-backup` всё же появится после первого бэкапа (на платном плане), откройте его: Notify — вы, окружение `production`; расписание `30 1 * * *` UTC он получает от сервера.

## 7. Firebase (push для `ly.automatica.octosfa`)

Push нужен, чтобы телефоны сразу узнавали о задачах и сообщениях; без ключа production работает, только push выключен. На пилоте сотрудники работают в легаси-приложении `ly.automatica.octosfa` со встроенным OctoSFA ([ADR-0145](../../docs/adr/0145-legacy-embed.md)), поэтому ключ — от **Firebase-проекта легаси**, а не проекта OctoSFA (решение 2026-12-01).

1. Firebase Console → проект легаси → Project settings → Your apps: приложения Android и iOS `ly.automatica.octosfa` уже есть (их файлы конфигурации — в репозитории легаси). Cloud Messaging: Firebase Cloud Messaging API (V1) включён; у iOS-приложения загружен ключ APNs (Apple app configuration).
2. Google Cloud Console того же проекта → IAM & Admin → Service accounts → Create: `fcm-sender-octosfa-production`, роль **Firebase Cloud Messaging API Admin**, больше ничего → Keys → Add key → JSON. Содержимое файла целиком → секрет `FCM_SERVICE_ACCOUNT_JSON` (шаг 8). Файл после этого удалите с компьютера. Если секрет уже задан ключом проекта OctoSFA — замените и перезапустите деплой того же sha.
3. Проверка — после входа сотрудника в объединённое приложение: `docker exec octosfa-production-worker-1 node apps/worker/bin/send-test-push.ts --user <почта>` ([ADR-0121](../../docs/adr/0121-push-acceptance.md)).

## 8. GitHub Environment `production`

GitHub → репозиторий → Settings → Environments → New environment `production`:
- **Required reviewers** не задаются: на тарифе организации GitHub отвечает `Please ensure the billing plan supports the required reviewers protection rule` (решение 2026-12-21 — без платных функций). Деплой начинается сразу после Run workflow; сам `deploy-production.yml` пускает только ручной запуск из `main` и коммит `main` с зелёным CI.
- **Deployment branches and tags:** Selected branches → `main` (бесплатно). **Обязательно:** без этого секреты production получит workflow из любой ветки, в том числе изменённый в ветке агента. Командой: `gh api -X PUT repos/octomatica/octosfa/environments/production -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'`, затем `gh api -X POST repos/octomatica/octosfa/environments/production/deployment-branch-policies -f name=main -f type=branch`.

Пароли генерируйте так: `openssl rand -base64 32 | tr -d '\n/+='` (каждый раз новый). Ограничения: без одинарной кавычки и переводов строки; деплой проверяет и называет переменную, не печатая значение.

**Variables** (Add variable):

| Имя | Значение |
| --- | --- |
| `SSH_HOST` | `<IP>` |
| `SSH_USER` | `deploy` |
| `API_LOCAL_PORT` | `8091` (как в шаге 4) |
| `ADMIN_LOCAL_PORT` | `8092` (как в шаге 4) |
| `B2_BUCKET_PHOTOS` | `octosfa-prod-photos` |
| `B2_S3_ENDPOINT` | `https://s3.eu-central-003.backblazeb2.com` (ваш endpoint из шага 5) |
| `B2_REGION` | `eu-central-003` (из endpoint) |
| `B2_BUCKET_BACKUPS` | `octosfa-prod-backups` |
| `BACKUP_AGE_RECIPIENT` | `age1…` из шага 0 (открытый ключ, не секрет) |
| `SENTRY_ORG`, `SENTRY_PROJECT_ADMIN` | как у staging (нужны только с `SENTRY_AUTH_TOKEN`) |
| `MIN_APP_VERSION` | не задавать, пока не понадобится ([ADR-0044](../../docs/adr/0044-minimum-app-version.md)) |

`ASSISTANT_MODEL` и лимиты помощника не задавайте.

**Secrets** (Add secret):

| Имя | Значение |
| --- | --- |
| `SSH_PRIVATE_KEY` | содержимое `~/.config/octosfa/production/deploy-key` целиком |
| `SSH_KNOWN_HOSTS` | вывод `ssh-keyscan -t ed25519 <IP>` со своего компьютера; отпечаток (`ssh-keygen -lf <(ssh-keyscan -t ed25519 <IP>)`) должен совпасть с записанным в шаге 3 |
| `POSTGRES_PASSWORD`, `SFA_OWNER_DB_PASSWORD`, `SFA_APP_DB_PASSWORD`, `SFA_PLATFORM_DB_PASSWORD` | четыре разных новых пароля |
| `JWT_SECRET` | новый, не короче 32 символов (`openssl rand -base64 48 \| tr -d '\n/+='`) |
| `DB_KEY_SECRET` | `openssl rand -base64 32` (ровно как выводит). **После первого деплоя не менять никогда:** телефоны потеряют копии ключей своих баз ([ADR-0042](../../docs/adr/0042-db-key-copy.md)) |
| `PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_PASSWORD` | ваш вход Platform admin в production; пароль — новый |
| `SENTRY_DSN_API`, `SENTRY_DSN_ADMIN` | ключи из шага 6 |
| `SENTRY_AUTH_TOKEN` | необязателен, шаг 6 |
| `B2_KEY_ID`, `B2_APPLICATION_KEY` | ключ бакета фото, шаг 5 |
| `BACKUP_B2_KEY_ID`, `BACKUP_B2_APPLICATION_KEY` | ключ Write Only бакета бэкапов, шаг 5 |
| `FCM_SERVICE_ACCOUNT_JSON` | JSON из шага 7 — ключ Firebase-проекта легаси (без него push выключен) |
| `CONNECTOR_SECRET_KEY` | `openssl rand -base64 32`, если клиент будет получать заказы вебхуком ([ADR-0134](../../docs/adr/0134-order-connectors-webhook.md)); иначе не задавать |

Не задавайте: `ANTHROPIC_API_KEY` (помощник на пилоте выключен), `CONNECTOR_SECRET_KEY_PREVIOUS` (только на время смены ключа), `SFA_STADIA_MAPS_API_KEY` (dart-define сборки мобилки, не деплою).

Все пароли и ключи сохраните и в менеджере паролей (раздел «OctoSFA production»): GitHub их потом не показывает.

## 9. Первый деплой

1. Выберите коммит: Actions → CI → последний зелёный прогон на `main` (событие push) → его sha.
2. Actions → **Deploy production** → Run workflow → Branch `main`, `sha` — этот коммит → Run.
3. Деплой начнётся сразу (ревьюера нет, шаг 8). Проверьте в заголовке прогона sha — тот, что выбрали.
4. Ждите 10–15 минут. В логе нормальны предупреждения `ANTHROPIC_API_KEY is not set` (и `CONNECTOR_SECRET_KEY`, если не задан). Шаг «Backup of the database before migrations» на первом деплое пишет `no release of octosfa-production has run yet (first deploy): nothing to back up`. На следующих деплоях этот шаг снимает бэкап; если Postgres остановлен или бэкап не удался, деплой останавливается до изменений. В конце — `release … is running`, шаг таймера бэкапа пишет `daily backup timer is on`, проверки с раннера — `admin: login page served` и `API: CORS allows https://sfa.octomatica.io`.

Упало — лог называет причину; что значат сообщения и как деплой откатывается сам — [infra/CLAUDE.md, «Если деплой упал»](../CLAUDE.md#staging) (всё так же, только окружение `production`).

## 10. Проверка

1. `https://api.sfa.octomatica.io/health` в браузере — `{"status":"ok"…}`.
2. `https://sfa.octomatica.io` — вход с `PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD`. Это первый Platform admin, деплой создал его сам; повторные деплои его не трогают.
3. WebSocket и лимит файлов — две команды из [staging/README.md](../staging/README.md#3-порты-и-nginx-root) с адресом `api.sfa.octomatica.io`.
4. На сервере (`ssh -i ~/.config/octosfa/production/deploy-key deploy@<IP>`):

   ```sh
   export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock
   docker compose -p octosfa-production ls                 # проект running
   systemctl --user list-timers octosfa-backup.timer       # следующий запуск бэкапа — ближайшие 01:30 UTC
   ```

5. **Первый бэкап и пробное восстановление** (не ждите ночи):

   ```sh
   systemctl --user start octosfa-backup.service
   journalctl --user -u octosfa-backup.service -n 5        # [backup] uploaded db/sfa-….dump.age to octosfa-prod-backups
   ```

   Затем проверочное восстановление по [docs/runbooks/db-restore.md](../../docs/runbooks/db-restore.md#2-проверочное-восстановление-в-отдельную-базу), раздел 2. Запомните вывод `cat ~/octosfa-production/backup.last` — так проверяете бэкап раз в неделю (шаг 6).
6. Алерты: проверка из [sentry-alerts.md](../../docs/runbooks/sentry-alerts.md), п. 6, на production (остановить и запустить воркер и API — команды `dc` ниже). Делайте до прихода сотрудников.

Дальше — обычная работа в админке: клиент, проект, шаблон визита, точки, сотрудники ([справка](../../docs/help/)). Демо-команды (`seed-demo-*`, демо-визиты) на production не запускайте.

## Служебное на сервере

Под `deploy`, из `~/octosfa-production`:

```sh
export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock
cd ~/octosfa-production
REL=$(cat current)
export API_IMAGE=octosfa-api:$REL ADMIN_IMAGE=octosfa-admin:$REL
dc() { docker compose -p octosfa-production --env-file .env -f "releases/$REL/compose.yaml" "$@"; }
dc ps; docker logs octosfa-production-api-1 --tail 100
```

Не печатайте `.env` и `docker inspect` контейнеров: там значения секретов. Runbooks в [docs/runbooks/](../../docs/runbooks/README.md) написаны для staging: на production те же команды с `octosfa-production` вместо `octosfa-staging`.

## Обновление и откат

- **Обновить:** Actions → Deploy production → новый зелёный коммит `main` → Approve. Перед миграциями деплой сам снимает бэкап; если бэкап не удался — деплой останавливается, ничего не меняя.
- **Откатить приложение:** тот же Run workflow с прежним sha (sha работающего релиза — в `~/octosfa-production/current`, прежнего — в `previous`). Быстрее, с сервера: `bash ~/octosfa-production/releases/$(cat ~/octosfa-production/current)/deploy.sh rollback`. Миграции не откатываются: схема остаётся новой, старый код с ней работает (миграции только расширяющие).
- **Вернуть данные** (удалили лишнее, база испорчена, сервер умер) — [docs/runbooks/db-restore.md](../../docs/runbooks/db-restore.md#3-аварийное-восстановление), раздел 3. Потеря — до суток данных, переданных после последнего бэкапа.
- **Сменить секрет:** новое значение в Environment `production` и деплой того же sha. Порядок для каждого ключа — [staging-secrets.md](../../docs/runbooks/staging-secrets.md) (то же для production). `DB_KEY_SECRET` не меняется.
- **Обновления системы** — общие с легаси: когда и как обновлять и перезагружать сервер, решает тот, кто его ведёт. После перезагрузки контейнеры production поднимутся сами (linger, rootless Docker пользователя `deploy`).
- **Обновился `docker.io`** — деплой пишет в шаге проверки сервера `warning: rootless extras … differ from dockerd …` (не останавливается). Вечером: `ssh -t webmaster@<IP> 'sudo bash /root/setup-root.sh deploy 3G 200%'` (extras новой версии), затем под `deploy`: `systemctl --user restart docker` — контейнеры production недоступны около минуты и поднимутся сами. Перезагрузка сервера вместо рестарта тоже подходит.

## Чек-лист «готово к пилоту»

- [ ] Ключ бэкапов `backup-age.key` — в менеджере паролей и офлайн-копии; ключ деплоя и все пароли — в менеджере паролей.
- [ ] Общий сервер: 22, 80, 443 открыты (`ufw status`), 8091/8092 свободны; общесерверное (шаг 1) не трогали, сайты легаси работают.
- [ ] `dig @ns1.vultr.com` и `dig @a.ns.selectel.ru` отвечают `<IP>` для `sfa.octomatica.io` и `api.sfa.octomatica.io`.
- [ ] `check-server.sh` под `deploy` — `ok`, без `warning`; вход на сервер по паролю невозможен.
- [ ] Сертификат на оба имени, `certbot renew --dry-run` проходит; конфиг — `/home/webmaster/nginx/sfa.octomatica.io.conf`, `nginx -t` — ok; `sites-enabled/default` на месте.
- [ ] B2: `octosfa-prod-photos` с правилами «пусто → 1» и `exports/ → 7/1`; `octosfa-prod-backups` с Object Lock (Governance, 30 дней) и правилом «пусто → 30/1»; ключ фото только на свой бакет, ключ бэкапов — Write Only только на свой.
- [ ] Sentry: свои DSN для production; проверка доступности перенесена со staging на `https://api.sfa.octomatica.io/health`; правила `production: new issue` и `production: threshold`; Notify у монитора `worker` для `production`; напоминание раз в неделю проверить `backup.last`.
- [ ] Environment `production`: только ветка `main` (`gh api repos/octomatica/octosfa/environments/production -q .deployment_branch_policy` → `custom_branch_policies: true`), ревьюера нет; `BACKUP_AGE_RECIPIENT` — 62 символа, не `age1pq1…`; все переменные и секреты из шага 8, ни одного значения со staging; `ANTHROPIC_API_KEY` нет.
- [ ] Первый деплой зелёный; `/health` ok; вход Platform admin в `https://sfa.octomatica.io`.
- [ ] WebSocket — `101 Switching Protocols`, файл 12 МБ — не `413`.
- [ ] Таймер бэкапа включён; ручной бэкап загружен; проверочное восстановление в `sfa_restore_check` сошлось и база удалена.
- [ ] Алерты проверены: остановка воркера и API дала письма.
- [ ] `FCM_SERVICE_ACCOUNT_JSON` — ключ Firebase-проекта легаси (шаг 7).
- [ ] Сотрудники получили легаси-приложение `ly.automatica.octosfa` со встроенным OctoSFA (адрес `https://api.sfa.octomatica.io`) — план [legacy-embed.md](../../docs/scenarios/legacy-embed.md); без него сотрудники в production не войдут.
- [ ] В календаре: проверочное восстановление раз в месяц; обновление системы раз в месяц.
