// GENERATED CODE - DO NOT MODIFY BY HAND
// coverage:ignore-file

// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get startupError =>
      'The phone could not unlock the app data. Your visits are safe. Try again; if it keeps failing, restart the phone.';

  @override
  String get tryAgain => 'Try again';

  @override
  String get cancel => 'Cancel';

  @override
  String get loginSubtitle => 'Sign in to start your day';

  @override
  String get loginSubtitleUnlock =>
      'Sign in to unlock the visits saved on this phone';

  @override
  String get loginEmail => 'Email';

  @override
  String get loginPassword => 'Password';

  @override
  String get loginRevoked =>
      'Access from this phone has ended, and its data was deleted. Contact your supervisor.';

  @override
  String get loginExpired => 'Your session has ended. Sign in again.';

  @override
  String get loginSubmitting => 'Signing in…';

  @override
  String get loginSubmit => 'Sign in';

  @override
  String get loginErrorEmptyFields => 'Enter your email and password.';

  @override
  String get loginErrorInvalidCredentials => 'Wrong email or password.';

  @override
  String get loginErrorNotAllowed =>
      'This app is for field staff and supervisors. Your account works in the web admin.';

  @override
  String get loginErrorTooManyAttempts =>
      'Too many sign-in attempts. Try again in a few minutes.';

  @override
  String get loginErrorOffline =>
      'No connection. Signing in needs the internet once, then the app works offline.';

  @override
  String get loginErrorOtherUserData =>
      'This phone has visits of another person that are not sent yet. They need to sign in here first. If they cannot, ask your supervisor.';

  @override
  String get loginErrorUnexpected =>
      'Could not sign in right now. Try again later.';

  @override
  String get tabDay => 'My day';

  @override
  String get tabOutlets => 'Outlets';

  @override
  String get tabTeam => 'Team';

  @override
  String get reminderTitle => 'Reminder about unsent visits';

  @override
  String get reminderBody =>
      'If visits are still on the phone in the evening, the app reminds you to connect to the network. It needs permission to show notifications.';

  @override
  String get reminderLater => 'No, thanks';

  @override
  String get reminderContinue => 'Continue';

  @override
  String get accountMenu => 'Account';

  @override
  String get accountLanguage => 'Language';

  @override
  String get languageSystem => 'System';

  @override
  String get languageEnglish => 'English';

  @override
  String get languageRussian => 'Русский';

  @override
  String get signOut => 'Sign out';

  @override
  String get signOutTitle => 'Sign out?';

  @override
  String get signOutUnsentTitle => 'Not everything is sent';

  @override
  String get signOutNeedsInternet =>
      'You will need the internet to sign in again.';

  @override
  String signOutUnsent(String items, int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$items are not sent yet.',
      one: '$items is not sent yet.',
    );
    return '$_temp0 They stay on this phone and will be sent after you sign in again with this account.';
  }

  @override
  String get signOutUnfinished =>
      'You have an unfinished visit. If another person signs in on this phone, it will be deleted.';

  @override
  String get signOutAnyway => 'Sign out anyway';

  @override
  String get syncNow => 'Sync now';

  @override
  String countVisits(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count visits',
      one: '1 visit',
    );
    return '$_temp0';
  }

  @override
  String countPhotos(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count photos',
      one: '1 photo',
    );
    return '$_temp0';
  }

  @override
  String countTasks(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count tasks',
      one: '1 task',
    );
    return '$_temp0';
  }

  @override
  String listAnd(String first, String second) {
    return '$first and $second';
  }

  @override
  String get syncUploading => 'Uploading…';

  @override
  String get syncUploadOver => 'Upload time is over';

  @override
  String syncUploadUntil(String date, String time) {
    return 'Upload possible until $date $time';
  }

  @override
  String syncNotAccepted(String items) {
    return '$items not accepted';
  }

  @override
  String get syncNoAccess => 'No access to the project';

  @override
  String get syncUpdateApp => 'Update the app';

  @override
  String syncWaiting(String items) {
    return '$items waiting for network';
  }

  @override
  String get syncNever => 'Not synced yet';

  @override
  String syncedAt(String time) {
    return 'Synced $time';
  }

  @override
  String get dayList => 'List';

  @override
  String get dayMap => 'Map';

  @override
  String get dayEmpty => 'No visits today yet.';

  @override
  String get dayEmptyHint => 'Pick an outlet to start a visit.';

  @override
  String get dayFindOutlet => 'Find an outlet';

  @override
  String get dayCorrectable => 'Can still be corrected';

  @override
  String dayPlan(int closed, int total) {
    return 'Plan for today · $closed of $total done';
  }

  @override
  String get dayOther => 'Outside the plan';

  @override
  String get dayNoForm => 'No visit form for this outlet';

  @override
  String get planNotStarted => 'Not started';

  @override
  String get planInProgress => 'In progress';

  @override
  String get planDone => 'Done';

  @override
  String get planCancelled => 'Cancelled';

  @override
  String get visitSent => 'Sent';

  @override
  String get visitNotAccepted => 'Not accepted';

  @override
  String get visitWaiting => 'Waiting for upload';

  @override
  String get visitInProgress => 'In progress';

  @override
  String get outletFallback => 'Outlet';

  @override
  String visitStarted(String time) {
    return 'Started $time';
  }

  @override
  String get continueVisit => 'Continue visit';

  @override
  String get outletsSearch => 'Name, code or address';

  @override
  String get outletsMine => 'My outlets';

  @override
  String get outletsTeam => 'Team';

  @override
  String get outletsEmpty =>
      'No outlets yet. They arrive with the next sync: pull down to sync now.';

  @override
  String get outletsNoMatch => 'No outlet matches the search.';

  @override
  String get outletNavigateFailed =>
      'No maps app on the phone could open the way.';

  @override
  String get outletTeam =>
      'An outlet of your team: visits here are done by your team.';

  @override
  String get outletFinishFirst =>
      'Finish the visit in progress before starting another.';

  @override
  String get outletOpenInProgress => 'Open the visit in progress';

  @override
  String get outletUpdateRequired =>
      'Update the app to start new visits. This version is no longer supported.';

  @override
  String get outletNoConfig =>
      'The visit form has not reached the phone yet. Connect to the network and pull down to sync.';

  @override
  String get outletNoTemplate => 'No visit form for this outlet.';

  @override
  String outletOutside(String distance) {
    return 'You are $distance from the outlet';
  }

  @override
  String outletOutsideHint(String radius) {
    return 'The visit form expects you within $radius. Check that this is the right outlet.';
  }

  @override
  String get outletStartAnyway => 'Start anyway';

  @override
  String get outletNotNow => 'Not now';

  @override
  String get outletLocating => 'Getting location…';

  @override
  String get outletChooseForm => 'Choose the visit form';

  @override
  String get outletStartVisit => 'Start visit';

  @override
  String get outletSkuNotReady =>
      'The product list has not fully reached the phone yet. Connect to the network and sync.';

  @override
  String get outletPlanned => 'In today\'s plan';

  @override
  String outletCode(String code) {
    return 'Code $code';
  }

  @override
  String get outletNewTask => 'New task';

  @override
  String get outletNavigate => 'Navigate';

  @override
  String get lowStorageTitle => 'The phone is almost full';

  @override
  String get lowStorageFree =>
      'Less than 500 MB is free. Free some space on the phone.';

  @override
  String lowStoragePhotos(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count photos are',
      one: '1 photo is',
    );
    return 'Less than 500 MB is free. $_temp0 not uploaded yet: connect to the network to send them and free the space.';
  }

  @override
  String distanceMetres(int metres) {
    return '$metres m';
  }

  @override
  String distanceKilometres(double kilometres) {
    final intl.NumberFormat kilometresNumberFormat =
        intl.NumberFormat.decimalPatternDigits(
          locale: localeName,
          decimalDigits: 1,
        );
    final String kilometresString = kilometresNumberFormat.format(kilometres);

    return '$kilometresString km';
  }

  @override
  String get mapNoPlan => 'No planned visits today.';

  @override
  String get mapNoCoordinates =>
      'The outlets of today\'s plan have no coordinates.';

  @override
  String get mapMyLocation => 'My location';

  @override
  String get mapYouAreHere => 'You are here';
}
