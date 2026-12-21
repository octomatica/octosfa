<img src="../assets/brand/octosfa-rounded.svg" width="72" align="right" alt="Иконка OctoSFA">

# Документация OctoSFA

Источник правды по продукту и архитектуре. Код следует этим документам; изменение решения — через правку RFC в PR или через ADR в `docs/adr/`.

| Документ | О чём |
| --- | --- |
| [RFC-0: Доменная модель](rfc/0000-domain-model.md) | тенанты, проекты, роли, справочники, метамодель визита, масштаб |
| [RFC-1: Офлайн-синхронизация](rfc/0001-offline-sync.md) | потоки вниз, outbox вверх, фото, ошибки, аутентификация, API |
| [RFC-2: Конфигурация визита и язык условий](rfc/0002-visit-config.md) | JSON Schema конфига, условия, валидация, фикстуры |
| [RFC-3: Архитектура и процесс](rfc/0003-architecture-and-process.md) | стек, монорепо, окружения, агенты, CI-гейты |
| [RFC-4: UX](rfc/0004-ux.md) | экран визита, блок по SKU, фото, синхронизация в UI, конструктор |
| [RFC-5: Отчётность](rfc/0005-reporting.md) | витрины, семантический слой, ReportDefinition, предагрегаты |
| [RFC-6: Распознавание полки](rfc/0006-shelf-recognition.md) | доля полки по брендам по фото, провайдер распознавания, замер точности (предложен, вне MVP) |
| [RFC-7: Полевые заказы](rfc/0007-orders.md) | предзаказы офлайн: справочники, черновик и отправка, расчёты, коннекторы; [исходная спека](rfc/0007-orders-source-spec.md) (вне срезов) |
| [План MVP](mvp-plan.md) | 8 вертикальных срезов, ход MVP по срезам, список «после MVP», срез 0, чек-лист, допущения о пилоте |
| [ADR](adr/README.md) | записи об изменённых решениях, список со статусами |
| [GDPR](gdpr/processing-register.md) | реестр обработки и [субобработчики](gdpr/subprocessors.md) для DPA; запросы клиента — [runbook](runbooks/gdpr-requests.md) |
| [Приёмочные сценарии](scenarios/README.md) | сценарии и задачи по срезам: [срез 0](scenarios/slice-0.md) (закрыт), [срез 1](scenarios/slice-1.md) (закрыт), [срез 2](scenarios/slice-2.md) (закрыт), [срез 3](scenarios/slice-3.md) (задачи слиты, ждёт приёмки), [срез 4](scenarios/slice-4.md) (задачи слиты, ждёт приёмки), [срез 5](scenarios/slice-5.md) (задачи слиты, ждёт приёмки), [срез 7](scenarios/slice-7.md) (задачи слиты, кроме прогона нагрузочного теста; ждёт приёмки); срез 6 вне MVP; [русский язык](scenarios/i18n-ru.md) (#310, вне срезов); [мессенджер команды](scenarios/messenger.md) (#44, вне срезов), [push-уведомления](scenarios/push.md) (#42, вне срезов), [ИИ-помощник по справке](scenarios/assistant.md) (#144, вне срезов), [полевые заказы](scenarios/orders.md) (RFC-7, вне срезов), [OctoSFA внутри легаси field1.pro](scenarios/legacy-embed.md) (пилот BowlWow, вне срезов), [камера photo_capture](scenarios/photo-capture.md) (вне срезов) |
| [Runbooks](runbooks/README.md) | что делать при сбое на staging: письма Sentry, воркер, B2, смена секретов, ключ подписи Android |

Диаграммы остались в исходных документах Claude Docs — ссылки внутри каждого файла.
