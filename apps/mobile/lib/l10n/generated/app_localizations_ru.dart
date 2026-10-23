// GENERATED CODE - DO NOT MODIFY BY HAND
// coverage:ignore-file

// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Russian (`ru`).
class AppLocalizationsRu extends AppLocalizations {
  AppLocalizationsRu([String locale = 'ru']) : super(locale);

  @override
  String get startupError =>
      'Телефону не удалось открыть данные приложения. Ваши визиты в сохранности. Попробуйте ещё раз; если не поможет, перезагрузите телефон.';

  @override
  String get tryAgain => 'Попробовать снова';

  @override
  String get cancel => 'Отмена';

  @override
  String get loginSubtitle => 'Войдите, чтобы начать день';

  @override
  String get loginSubtitleUnlock =>
      'Войдите, чтобы открыть визиты, сохранённые на этом телефоне';

  @override
  String get loginEmail => 'Эл. почта';

  @override
  String get loginPassword => 'Пароль';

  @override
  String get loginRevoked =>
      'Доступ с этого телефона закрыт, его данные удалены. Обратитесь к супервайзеру.';

  @override
  String get loginExpired => 'Сеанс завершён. Войдите снова.';

  @override
  String get loginSubmitting => 'Вход…';

  @override
  String get loginSubmit => 'Войти';

  @override
  String get loginErrorEmptyFields => 'Введите эл. почту и пароль.';

  @override
  String get loginErrorInvalidCredentials => 'Неверная эл. почта или пароль.';

  @override
  String get loginErrorNotAllowed =>
      'Это приложение для полевых сотрудников и супервайзеров. Ваша учётная запись работает в веб-админке.';

  @override
  String get loginErrorTooManyAttempts =>
      'Слишком много попыток входа. Попробуйте через несколько минут.';

  @override
  String get loginErrorOffline =>
      'Нет связи. Для входа интернет нужен один раз, дальше приложение работает без сети.';

  @override
  String get loginErrorOtherUserData =>
      'На этом телефоне есть неотправленные визиты другого человека. Сначала здесь должен войти он. Если это невозможно, обратитесь к супервайзеру.';

  @override
  String get loginErrorUnexpected =>
      'Сейчас войти не удалось. Попробуйте позже.';

  @override
  String get tabDay => 'Мой день';

  @override
  String get tabOutlets => 'Точки';

  @override
  String get tabTeam => 'Команда';

  @override
  String get reminderTitle => 'Напоминание о неотправленных визитах';

  @override
  String get reminderBody =>
      'Если вечером на телефоне останутся неотправленные визиты, приложение напомнит подключиться к сети. Для этого нужно разрешение на уведомления.';

  @override
  String get reminderLater => 'Нет, спасибо';

  @override
  String get reminderContinue => 'Продолжить';

  @override
  String get accountMenu => 'Аккаунт';

  @override
  String get accountLanguage => 'Язык';

  @override
  String get languageSystem => 'Как в телефоне';

  @override
  String get languageEnglish => 'English';

  @override
  String get languageRussian => 'Русский';

  @override
  String get signOut => 'Выйти';

  @override
  String get signOutTitle => 'Выйти?';

  @override
  String get signOutUnsentTitle => 'Не всё отправлено';

  @override
  String get signOutNeedsInternet => 'Чтобы войти снова, понадобится интернет.';

  @override
  String signOutUnsent(String items, int count) {
    return 'Ещё не отправлено: $items. Они останутся на этом телефоне и отправятся, когда вы снова войдёте с этой учётной записью.';
  }

  @override
  String get signOutUnfinished =>
      'У вас есть незавершённый визит. Если на этом телефоне войдёт другой человек, он будет удалён.';

  @override
  String get signOutAnyway => 'Всё равно выйти';

  @override
  String get syncNow => 'Синхронизировать';

  @override
  String countVisits(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count визита',
      many: '$count визитов',
      few: '$count визита',
      one: '$count визит',
    );
    return '$_temp0';
  }

  @override
  String countPhotos(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count фото',
    );
    return '$_temp0';
  }

  @override
  String countTasks(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count задачи',
      many: '$count задач',
      few: '$count задачи',
      one: '$count задача',
    );
    return '$_temp0';
  }

  @override
  String listAnd(String first, String second) {
    return '$first и $second';
  }

  @override
  String get syncUploading => 'Отправка…';

  @override
  String get syncUploadOver => 'Время отправки истекло';

  @override
  String syncUploadUntil(String date, String time) {
    return 'Отправить можно до $date $time';
  }

  @override
  String syncNotAccepted(String items) {
    return 'Не приняты: $items';
  }

  @override
  String get syncNoAccess => 'Нет доступа к проекту';

  @override
  String get syncUpdateApp => 'Обновите приложение';

  @override
  String syncWaiting(String items) {
    return 'Ждут сети: $items';
  }

  @override
  String get syncNever => 'Ещё не синхронизировано';

  @override
  String syncedAt(String time) {
    return 'Синхронизировано в $time';
  }

  @override
  String get dayList => 'Список';

  @override
  String get dayMap => 'Карта';

  @override
  String get dayEmpty => 'Сегодня визитов ещё нет.';

  @override
  String get dayEmptyHint => 'Выберите точку, чтобы начать визит.';

  @override
  String get dayFindOutlet => 'Найти точку';

  @override
  String get dayCorrectable => 'Ещё можно исправить';

  @override
  String dayPlan(int closed, int total) {
    return 'План на сегодня · выполнено $closed из $total';
  }

  @override
  String get dayOther => 'Вне плана';

  @override
  String get dayNoForm => 'Для этой точки нет формы визита';

  @override
  String get planNotStarted => 'Не начат';

  @override
  String get planInProgress => 'Идёт';

  @override
  String get planDone => 'Выполнен';

  @override
  String get planCancelled => 'Отменён';

  @override
  String get visitSent => 'Отправлен';

  @override
  String get visitNotAccepted => 'Не принят';

  @override
  String get visitWaiting => 'Ждёт отправки';

  @override
  String get visitInProgress => 'Визит идёт';

  @override
  String get outletFallback => 'Точка';

  @override
  String visitStarted(String time) {
    return 'Начат в $time';
  }

  @override
  String get continueVisit => 'Продолжить визит';

  @override
  String get outletsSearch => 'Название, код или адрес';

  @override
  String get outletsMine => 'Мои точки';

  @override
  String get outletsTeam => 'Команда';

  @override
  String get outletsEmpty =>
      'Точек пока нет. Они придут со следующей синхронизацией: потяните список вниз, чтобы синхронизировать сейчас.';

  @override
  String get outletsNoMatch => 'По запросу точек не найдено.';

  @override
  String get outletNavigateFailed =>
      'На телефоне нет приложения карт, которое может построить маршрут.';

  @override
  String get outletTeam =>
      'Точка вашей команды: визиты здесь проводит команда.';

  @override
  String get outletFinishFirst =>
      'Завершите текущий визит, прежде чем начинать новый.';

  @override
  String get outletOpenInProgress => 'Открыть текущий визит';

  @override
  String get outletUpdateRequired =>
      'Обновите приложение, чтобы начинать новые визиты. Эта версия больше не поддерживается.';

  @override
  String get outletNoConfig =>
      'Форма визита ещё не пришла на телефон. Подключитесь к сети и потяните вниз, чтобы синхронизировать.';

  @override
  String get outletNoTemplate => 'Для этой точки нет формы визита.';

  @override
  String outletOutside(String distance) {
    return 'Вы в $distance от точки';
  }

  @override
  String outletOutsideHint(String radius) {
    return 'Форма визита ожидает вас в пределах $radius. Проверьте, что это нужная точка.';
  }

  @override
  String get outletStartAnyway => 'Всё равно начать';

  @override
  String get outletNotNow => 'Не сейчас';

  @override
  String get outletLocating => 'Определяем местоположение…';

  @override
  String get outletChooseForm => 'Выберите форму визита';

  @override
  String get outletStartVisit => 'Начать визит';

  @override
  String get outletSkuNotReady =>
      'Список товаров ещё не полностью пришёл на телефон. Подключитесь к сети и синхронизируйтесь.';

  @override
  String get outletPlanned => 'В плане на сегодня';

  @override
  String outletCode(String code) {
    return 'Код $code';
  }

  @override
  String get outletNewTask => 'Новая задача';

  @override
  String get outletNavigate => 'Маршрут';

  @override
  String get lowStorageTitle => 'Память телефона почти заполнена';

  @override
  String get lowStorageFree =>
      'Свободно меньше 500 МБ. Освободите место на телефоне.';

  @override
  String lowStoragePhotos(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count фото ещё не отправлены',
      many: '$count фото ещё не отправлены',
      few: '$count фото ещё не отправлены',
      one: '$count фото ещё не отправлено',
    );
    return 'Свободно меньше 500 МБ. $_temp0: подключитесь к сети, чтобы отправить их и освободить место.';
  }

  @override
  String distanceMetres(int metres) {
    return '$metres м';
  }

  @override
  String distanceKilometres(double kilometres) {
    final intl.NumberFormat kilometresNumberFormat =
        intl.NumberFormat.decimalPatternDigits(
          locale: localeName,
          decimalDigits: 1,
        );
    final String kilometresString = kilometresNumberFormat.format(kilometres);

    return '$kilometresString км';
  }

  @override
  String get mapNoPlan => 'На сегодня визитов в плане нет.';

  @override
  String get mapNoCoordinates => 'У точек сегодняшнего плана нет координат.';

  @override
  String get mapMyLocation => 'Моё местоположение';

  @override
  String get mapYouAreHere => 'Вы здесь';
}
