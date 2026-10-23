# Ключ подписи Android

[ADR-0069](../adr/0069-mobile-versioning-and-releases.md) п. 1, задача 7.9. Сборки для тестеров (Firebase App Distribution, [В11](../scenarios/slice-7.md#q11)) подписываются ключом из keystore на машине владельца, с которой он запускает `apps/mobile/tool/release.sh` ([ADR-0095](../adr/0095-local-mobile-release.md)). Ни в репозитории, ни в GitHub Secrets ключа нет.

## Где лежит

- **Файл keystore** — на машине владельца, вне репозитория (например `~/.config/octosfa/android/octosfa-upload.jks`, права `600`).
- **Путь и алиас** — переменные окружения `SFA_UPLOAD_KEYSTORE` и `SFA_UPLOAD_KEY_ALIAS` (по умолчанию `upload`); **пароль** `tool/release.sh` спрашивает без эха. Значения — в менеджере паролей владельца ([apps/mobile/CLAUDE.md §«Релиз»](../../apps/mobile/CLAUDE.md#релиз)).
- **Копия** — вне машины, обязательно: зашифрованный файл keystore и пароли в менеджере паролей владельца (вложение) **и** на отдельном носителе. Без копии потеря диска Manjaro = потеря ключа.

Проверить, что копия рабочая (раз в квартал и после создания):

```sh
keytool -list -v -keystore <копия>.jks -alias <алиас>   # спросит пароль хранилища
```

SHA-256 сертификата должен совпасть с отпечатком текущей сборки: `keytool -printcert -jarfile app-staging-release.apk`.

## Восстановить из копии

Машина заменена, диск потерян или файл повреждён:

1. Положить keystore из копии в новое место, `chmod 600`, указать путь в `SFA_UPLOAD_KEYSTORE`.
2. Проверить `keytool -list` (выше), затем выпустить следующую тестовую сборку (`tool/release.sh`) и убедиться, что телефон тестера обновляется поверх установленной версии без удаления.

## Ключ потерян без копии

- **Пока приложение не в Google Play** (MVP, [#272](https://github.com/champion-automatica/octosfa/issues/272)): создать новый keystore (`keytool -genkeypair -v -keystore upload-keystore.jks -keyalg RSA -keysize 4096 -validity 10000 -alias upload`), сразу сделать копию, обновить `SFA_UPLOAD_KEYSTORE`. Новая подпись не ставится поверх старой: тестерам нужно удалить приложение и поставить заново. **Перед удалением** — все визиты и фото на телефоне должны быть отправлены (экран синхронизации без ожидающих), иначе они пропадут.
- **После публикации в Google Play** (Play App Signing хранит ключ приложения): ключ, которым подписываем мы, — upload key. Новый upload key: Play Console → Setup → App signing → Request upload key reset, приложить сертификат нового ключа (`keytool -export -rfc -alias upload -file upload_certificate.pem -keystore upload-keystore.jks`). Пользователи ничего не переустанавливают.

## Утечка ключа

До Google Play — новый ключ (как при потере) и переустановка у тестеров. После — сброс upload key через Play Console (выше); ключ приложения у Google не утёк.
