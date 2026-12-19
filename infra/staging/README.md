# Staging: подготовка сервера

Инструкция для владельца и администратора общего сервера ([ADR-0010](../../docs/adr/0010-staging-shared-server.md)). Production для пилота на своём сервере — [infra/production/README.md](../production/README.md). Как устроен деплой и как откатить — [infra/CLAUDE.md](../CLAUDE.md#staging).

Всё ниже делается один раз. Деплой root не использует, nginx и системный Docker не трогает.

## 1. Пользователь и Docker (root)

Пользователь `deploy` уже создан: вход только по ключу, без пароля и `sudo`, не в группе `docker`. Скопируйте на сервер `infra/staging/server/setup-root.sh` и запустите:

```sh
sudo bash setup-root.sh deploy 3G 200%
```

Скрипт идемпотентный. Он:

- ставит `uidmap`, `dbus-user-session` и `docker-ce-rootless-extras` той же версии, что установленный `docker-ce`, и закрепляет extras (`apt-mark hold`). Обновлять `docker-ce` — только вместе с extras. На сервере с Docker Ubuntu (`docker.io`, production пилота) — статический архив extras Docker той же версии в `/usr/bin` и `slirp4netns`, см. [production/README.md](../production/README.md#3-подготовка-сервера-webmaster-через-sudo-один-раз);
- включает `loginctl enable-linger deploy`: контейнеры работают без открытой SSH-сессии;
- задаёт лимит всему пользователю: `systemctl set-property user-<uid>.slice MemoryLimit=3G CPUQuota=200%` (на cgroup v2 — `MemoryMax`). Значения можно поменять повторным запуском;
- ставит и запускает rootless Docker пользователя, если он ещё не запущен.

Скрипт отказывается работать, если `deploy` состоит в группах `docker`, `sudo`, `admin` или `wheel`.

## 2. Проверка (под `deploy`)

```sh
bash check-server.sh     # из infra/staging/
```

Ожидается `[check-server] ok: rootless Docker, linger, user-<uid>.slice memory limit … bytes, CPU …`. Ту же проверку деплой выполняет перед каждой выкаткой.

## 3. Порты и nginx (root)

1. Выберите два свободных порта (`ss -ltn`) и запишите их в переменные Environment `staging`: `API_LOCAL_PORT`, `ADMIN_LOCAL_PORT`. Контейнеры слушают их только на `127.0.0.1`.
2. Получите сертификат Let's Encrypt `staging.sfa.octomatica.io` на оба имени, не трогая конфиги: `certbot certonly --nginx -d staging.sfa.octomatica.io -d api.staging.sfa.octomatica.io`. Шаблон ждёт его в `/etc/letsencrypt/live/staging.sfa.octomatica.io/` и файлы Certbot `options-ssl-nginx.conf`, `ssl-dhparams.pem` (их ставит пакет `certbot` с плагином nginx).
3. Установите конфиг из шаблона `nginx/octosfa.conf` (общий с production, [ADR-0144](../../docs/adr/0144-pilot-production.md); вместо `8091`/`8092` — ваши порты). С доменами staging шаблон даёт тот же файл, что и прежний `octosfa-staging.conf`: уже установленный конфиг менять не нужно.

   ```sh
   sudo cp /etc/nginx/sites-available/octosfa-staging.conf ~/octosfa-staging.conf.bak 2>/dev/null
   ADMIN_HOST=staging.sfa.octomatica.io API_HOST=api.staging.sfa.octomatica.io API_LOCAL_PORT=8091 ADMIN_LOCAL_PORT=8092 \
     envsubst '${ADMIN_HOST} ${API_HOST} ${API_LOCAL_PORT} ${ADMIN_LOCAL_PORT}' \
     < octosfa.conf | sudo tee /etc/nginx/sites-available/octosfa-staging.conf >/dev/null
   sudo ln -sf /etc/nginx/sites-available/octosfa-staging.conf /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   ```

   Если `nginx -t` ругается — верните копию (`sudo cp ~/octosfa-staging.conf.bak /etc/nginx/sites-available/octosfa-staging.conf`) и снова `nginx -t`.

Шаблон повторяет вид, в котором файл держит `certbot --nginx`: строки `listen … ssl`, `ssl_*`, `include /etc/letsencrypt/options-ssl-nginx.conf` с пометкой `# managed by Certbot` и серверы на порту 80 с редиректом на https. Поэтому шаблон можно ставить поверх файла, который уже правил Certbot, и продление сертификата (`certbot renew`) файл не меняет. Если сервер когда-нибудь получит другие пути сертификатов — поправьте их в шаблоне, а не только на сервере: шаблон и сервер должны совпадать, иначе следующая установка шаблона откатит правку.

Шаблон перезаписывает `X-Forwarded-For` адресом клиента: API доверяет этому заголовку (`TRUST_PROXY=true`) при подсчёте неудачных входов, и клиент не должен его подменять. До первого деплоя nginx отвечает 502 — это нормально.

Что в шаблоне сверх простого проксирования, и когда это нужно:

- **WebSocket мессенджера** ([ADR-0103](../../docs/adr/0103-chat-realtime.md), с M.4): пути `/api/mobile/v1/realtime` и `/api/admin/v1/realtime` пропускают `Upgrade` и держат соединение до 120 с без данных (API пингует каждые 30 с). Без этого блока «Чаты» открываются, но новые сообщения приходят только при перечитывании списка раз в минуту.
- **Файлы чата из админки** ([ADR-0108](../../docs/adr/0108-admin-chats.md) п. 9, с M.8): путь `…/chats/{id}/attachments/{id}` принимает тело до 28 МБ — файл до 20 МБ идёт в base64, это около 27 МБ, а общий лимит — 10 МБ. Без этого файлы больше ~7,5 МБ получают 413, админка пишет «Файл больше допустимого».

Проверка после установки и деплоя:

- WebSocket: `curl -si --http1.1 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H "Sec-WebSocket-Key: $(openssl rand -base64 16)" https://api.staging.sfa.octomatica.io/api/mobile/v1/realtime | head -1` — `HTTP/1.1 101 Switching Protocols`;
- лимит файлов: `head -c 12000000 /dev/zero | curl -s -o /dev/null -w '%{http_code}\n' -X PUT --data-binary @- https://api.staging.sfa.octomatica.io/api/admin/v1/projects/x/chats/x/attachments/x` — не `413` (без входа API ответит `401` или `415`: запрос дошёл до API).

Новый блок в шаблоне — новая строка в списке выше, и владелец ставит шаблон заново этой же командой.

## 4. GitHub Environment `staging`

Имена — [ADR-0010](../../docs/adr/0010-staging-shared-server.md). Переменные: `SSH_HOST`, `SSH_USER`, `API_LOCAL_PORT`, `ADMIN_LOCAL_PORT`. Секреты: `SSH_PRIVATE_KEY`, `SSH_KNOWN_HOSTS` (`ssh-keyscan <host>`; отпечаток сверьте с `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` на самом сервере, иначе можно записать ключ подменённого сервера), `POSTGRES_PASSWORD`, `SFA_OWNER_DB_PASSWORD`, `SFA_APP_DB_PASSWORD`, `SFA_PLATFORM_DB_PASSWORD`, `JWT_SECRET` (≥ 32 символов), `DB_KEY_SECRET` (`openssl rand -base64 32`, [ADR-0042](../../docs/adr/0042-db-key-copy.md); после первой выкатки не менять — копии ключей телефонов станут нечитаемыми), `PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_PASSWORD`.

Ограничения значений (деплой проверяет и называет переменную, не печатая значение): без одинарной кавычки и переводов строки; пароли БД — только печатные ASCII. Удобно генерировать так: `openssl rand -base64 32 | tr -d '\n/+='`.

В настройках Environment включите «Deployment branches: только `main`».
