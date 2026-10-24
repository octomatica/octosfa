# Staging: подготовка сервера

Инструкция для владельца и администратора общего сервера ([ADR-0010](../../docs/adr/0010-staging-shared-server.md)). Как устроен деплой и как откатить — [infra/CLAUDE.md](../CLAUDE.md#staging).

Всё ниже делается один раз. Деплой root не использует, nginx и системный Docker не трогает.

## 1. Пользователь и Docker (root)

Пользователь `deploy` уже создан: вход только по ключу, без пароля и `sudo`, не в группе `docker`. Скопируйте на сервер `infra/staging/server/setup-root.sh` и запустите:

```sh
sudo bash setup-root.sh deploy 3G 200%
```

Скрипт идемпотентный. Он:

- ставит `uidmap`, `dbus-user-session` и `docker-ce-rootless-extras` той же версии, что установленный `docker-ce`, и закрепляет extras (`apt-mark hold`). Обновлять `docker-ce` — только вместе с extras;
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
2. Получите сертификаты для `staging.sfa.octomatica.io` и `api.staging.sfa.octomatica.io` тем способом, что принят на сервере (например, `certbot certonly --nginx -d staging.sfa.octomatica.io -d api.staging.sfa.octomatica.io` или по отдельности). Пути в шаблоне — Let's Encrypt по умолчанию, при другом расположении поправьте их.
3. Установите конфиг из шаблона `nginx/octosfa-staging.conf`:

   ```sh
   API_LOCAL_PORT=… ADMIN_LOCAL_PORT=… envsubst '${API_LOCAL_PORT} ${ADMIN_LOCAL_PORT}' \
     < octosfa-staging.conf > /etc/nginx/sites-available/octosfa-staging.conf
   ln -s /etc/nginx/sites-available/octosfa-staging.conf /etc/nginx/sites-enabled/
   nginx -t && systemctl reload nginx
   ```

Шаблон перезаписывает `X-Forwarded-For` адресом клиента: API доверяет этому заголовку (`TRUST_PROXY=true`) при подсчёте неудачных входов, и клиент не должен его подменять. До первого деплоя nginx отвечает 502 — это нормально.

Мессенджер ([ADR-0103](../../docs/adr/0103-chat-realtime.md)): пути `/api/mobile/v1/realtime` и `/api/admin/v1/realtime` — WebSocket, шаблон пропускает для них `Upgrade` и держит соединение до 120 с без данных (API пингует каждые 30 с). Сервер, настроенный по шаблону до этого раздела, обновите тем же `envsubst` и `nginx -t && systemctl reload nginx`; если установленный файл уже правил Certbot — вставьте блоки руками, см. ниже. Проверка после деплоя: `curl -si --http1.1 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H "Sec-WebSocket-Key: $(openssl rand -base64 16)" https://api.staging.sfa.octomatica.io/api/mobile/v1/realtime | head -1` — `HTTP/1.1 101 Switching Protocols`.

### Обновление nginx, если конфиг правил Certbot

`certbot --nginx` переписывает установленный файл: убирает `${…}`, ставит свои строки `listen 443 ssl`, `ssl_certificate`, `include /etc/letsencrypt/options-ssl-nginx.conf` и серверы с редиректом с 80. После этого шаблон целиком **не ставьте** — `envsubst` затрёт строки Certbot и сертификаты. Новые блоки шаблона переносите руками в `/etc/nginx/sites-available/octosfa-staging.conf`.

1. Сохраните копию: `sudo cp /etc/nginx/sites-available/octosfa-staging.conf ~/octosfa-staging.conf.bak`.
2. Найдите сервер `server_name api.staging.sfa.octomatica.io;` с `listen 443` и вставьте недостающие блоки **перед** его `location / {`. Вместо `8091` подставьте свой `API_LOCAL_PORT` — тот же порт, что в `proxy_pass` у `location /`.

   WebSocket мессенджера ([ADR-0103](../../docs/adr/0103-chat-realtime.md), нужен с M.4): без него «Чаты» открываются, но новые сообщения приходят только при перечитывании списка раз в минуту.

   ```nginx
       location ~ ^/api/(mobile|admin)/v1/realtime$ {
           proxy_pass http://127.0.0.1:8091;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection "upgrade";
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-For $remote_addr;
           proxy_set_header X-Forwarded-Proto $scheme;
           proxy_set_header X-Request-Id $request_id;
           proxy_read_timeout 120s;
       }
   ```

   Файлы чата из админки ([ADR-0108](../../docs/adr/0108-admin-chats.md) п. 9, нужен с M.8): файл до 20 МБ идёт в base64, это около 27 МБ тела, а общий лимит сервера — 10 МБ. Без блока файлы больше ~7,5 МБ получают 413, админка пишет «Файл больше допустимого».

   ```nginx
       location ~ ^/api/admin/v1/projects/[^/]+/chats/[^/]+/attachments/[^/]+$ {
           client_max_body_size 28m;
           proxy_pass http://127.0.0.1:8091;
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-For $remote_addr;
           proxy_set_header X-Forwarded-Proto $scheme;
           proxy_set_header X-Request-Id $request_id;
           proxy_read_timeout 120s;
       }
   ```

3. Проверьте и примените: `sudo nginx -t && sudo systemctl reload nginx`. Если `nginx -t` ругается — верните копию из шага 1 и снова `nginx -t`.
4. Проверьте:
   - WebSocket — `curl` из абзаца про мессенджер выше отвечает `HTTP/1.1 101 Switching Protocols`;
   - лимит файлов — `head -c 12000000 /dev/zero | curl -s -o /dev/null -w '%{http_code}\n' -X PUT --data-binary @- https://api.staging.sfa.octomatica.io/api/admin/v1/projects/x/chats/x/attachments/x` отвечает не `413` (без входа API ответит `401` — это нормально: запрос дошёл до API).

Блоки шаблона `nginx/octosfa-staging.conf` и этот раздел меняются вместе: новый `location` в шаблоне — новый шаг здесь.

## 4. GitHub Environment `staging`

Имена — [ADR-0010](../../docs/adr/0010-staging-shared-server.md). Переменные: `SSH_HOST`, `SSH_USER`, `API_LOCAL_PORT`, `ADMIN_LOCAL_PORT`. Секреты: `SSH_PRIVATE_KEY`, `SSH_KNOWN_HOSTS` (`ssh-keyscan <host>`; отпечаток сверьте с `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` на самом сервере, иначе можно записать ключ подменённого сервера), `POSTGRES_PASSWORD`, `SFA_OWNER_DB_PASSWORD`, `SFA_APP_DB_PASSWORD`, `SFA_PLATFORM_DB_PASSWORD`, `JWT_SECRET` (≥ 32 символов), `DB_KEY_SECRET` (`openssl rand -base64 32`, [ADR-0042](../../docs/adr/0042-db-key-copy.md); после первой выкатки не менять — копии ключей телефонов станут нечитаемыми), `PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_PASSWORD`.

Ограничения значений (деплой проверяет и называет переменную, не печатая значение): без одинарной кавычки и переводов строки; пароли БД — только печатные ASCII. Удобно генерировать так: `openssl rand -base64 32 | tr -d '\n/+='`.

В настройках Environment включите «Deployment branches: только `main`».
