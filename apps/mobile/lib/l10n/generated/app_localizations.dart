// GENERATED CODE - DO NOT MODIFY BY HAND
// coverage:ignore-file
import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';
import 'app_localizations_ru.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'generated/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale)
    : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations)!;
  }

  static const LocalizationsDelegate<AppLocalizations> delegate =
      _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegate, GlobalCupertinoLocalizations.delegate,
  /// and GlobalWidgetsLocalizations.delegate.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[
    Locale('en'),
    Locale('ru'),
  ];

  /// No description provided for @startupError.
  ///
  /// In en, this message translates to:
  /// **'The phone could not unlock the app data. Your visits are safe. Try again; if it keeps failing, restart the phone.'**
  String get startupError;

  /// No description provided for @tryAgain.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get tryAgain;

  /// No description provided for @cancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel'**
  String get cancel;

  /// No description provided for @loginSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Sign in to start your day'**
  String get loginSubtitle;

  /// No description provided for @loginSubtitleUnlock.
  ///
  /// In en, this message translates to:
  /// **'Sign in to unlock the visits saved on this phone'**
  String get loginSubtitleUnlock;

  /// No description provided for @loginEmail.
  ///
  /// In en, this message translates to:
  /// **'Email'**
  String get loginEmail;

  /// No description provided for @loginPassword.
  ///
  /// In en, this message translates to:
  /// **'Password'**
  String get loginPassword;

  /// No description provided for @loginRevoked.
  ///
  /// In en, this message translates to:
  /// **'Access from this phone has ended, and its data was deleted. Contact your supervisor.'**
  String get loginRevoked;

  /// No description provided for @loginExpired.
  ///
  /// In en, this message translates to:
  /// **'Your session has ended. Sign in again.'**
  String get loginExpired;

  /// No description provided for @loginSubmitting.
  ///
  /// In en, this message translates to:
  /// **'Signing in…'**
  String get loginSubmitting;

  /// No description provided for @loginSubmit.
  ///
  /// In en, this message translates to:
  /// **'Sign in'**
  String get loginSubmit;

  /// No description provided for @loginErrorEmptyFields.
  ///
  /// In en, this message translates to:
  /// **'Enter your email and password.'**
  String get loginErrorEmptyFields;

  /// No description provided for @loginErrorInvalidCredentials.
  ///
  /// In en, this message translates to:
  /// **'Wrong email or password.'**
  String get loginErrorInvalidCredentials;

  /// No description provided for @loginErrorNotAllowed.
  ///
  /// In en, this message translates to:
  /// **'This app is for field staff and supervisors. Your account works in the web admin.'**
  String get loginErrorNotAllowed;

  /// No description provided for @loginErrorTooManyAttempts.
  ///
  /// In en, this message translates to:
  /// **'Too many sign-in attempts. Try again in a few minutes.'**
  String get loginErrorTooManyAttempts;

  /// No description provided for @loginErrorOffline.
  ///
  /// In en, this message translates to:
  /// **'No connection. Signing in needs the internet once, then the app works offline.'**
  String get loginErrorOffline;

  /// No description provided for @loginErrorOtherUserData.
  ///
  /// In en, this message translates to:
  /// **'This phone has visits of another person that are not sent yet. They need to sign in here first. If they cannot, ask your supervisor.'**
  String get loginErrorOtherUserData;

  /// No description provided for @loginErrorUnexpected.
  ///
  /// In en, this message translates to:
  /// **'Could not sign in right now. Try again later.'**
  String get loginErrorUnexpected;

  /// No description provided for @tabDay.
  ///
  /// In en, this message translates to:
  /// **'My day'**
  String get tabDay;

  /// No description provided for @tabOutlets.
  ///
  /// In en, this message translates to:
  /// **'Outlets'**
  String get tabOutlets;

  /// No description provided for @tabTeam.
  ///
  /// In en, this message translates to:
  /// **'Team'**
  String get tabTeam;

  /// No description provided for @reminderTitle.
  ///
  /// In en, this message translates to:
  /// **'Reminder about unsent visits'**
  String get reminderTitle;

  /// No description provided for @reminderBody.
  ///
  /// In en, this message translates to:
  /// **'If visits are still on the phone in the evening, the app reminds you to connect to the network. It needs permission to show notifications.'**
  String get reminderBody;

  /// No description provided for @reminderLater.
  ///
  /// In en, this message translates to:
  /// **'No, thanks'**
  String get reminderLater;

  /// No description provided for @reminderContinue.
  ///
  /// In en, this message translates to:
  /// **'Continue'**
  String get reminderContinue;

  /// No description provided for @accountMenu.
  ///
  /// In en, this message translates to:
  /// **'Account'**
  String get accountMenu;

  /// No description provided for @accountLanguage.
  ///
  /// In en, this message translates to:
  /// **'Language'**
  String get accountLanguage;

  /// The app follows the language of the phone (ADR-0094).
  ///
  /// In en, this message translates to:
  /// **'System'**
  String get languageSystem;

  /// Always the name of the language in itself.
  ///
  /// In en, this message translates to:
  /// **'English'**
  String get languageEnglish;

  /// Always the name of the language in itself.
  ///
  /// In en, this message translates to:
  /// **'Русский'**
  String get languageRussian;

  /// No description provided for @signOut.
  ///
  /// In en, this message translates to:
  /// **'Sign out'**
  String get signOut;

  /// No description provided for @signOutTitle.
  ///
  /// In en, this message translates to:
  /// **'Sign out?'**
  String get signOutTitle;

  /// No description provided for @signOutUnsentTitle.
  ///
  /// In en, this message translates to:
  /// **'Not everything is sent'**
  String get signOutUnsentTitle;

  /// No description provided for @signOutNeedsInternet.
  ///
  /// In en, this message translates to:
  /// **'You will need the internet to sign in again.'**
  String get signOutNeedsInternet;

  /// [items] lists visits and photos, [count] is their total.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{{items} is not sent yet.} other{{items} are not sent yet.}} They stay on this phone and will be sent after you sign in again with this account.'**
  String signOutUnsent(String items, int count);

  /// No description provided for @signOutUnfinished.
  ///
  /// In en, this message translates to:
  /// **'You have an unfinished visit. If another person signs in on this phone, it will be deleted.'**
  String get signOutUnfinished;

  /// No description provided for @signOutAnyway.
  ///
  /// In en, this message translates to:
  /// **'Sign out anyway'**
  String get signOutAnyway;

  /// No description provided for @syncNow.
  ///
  /// In en, this message translates to:
  /// **'Sync now'**
  String get syncNow;

  /// No description provided for @countVisits.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 visit} other{{count} visits}}'**
  String countVisits(int count);

  /// No description provided for @countPhotos.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 photo} other{{count} photos}}'**
  String countPhotos(int count);

  /// No description provided for @countTasks.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 task} other{{count} tasks}}'**
  String countTasks(int count);

  /// No description provided for @listAnd.
  ///
  /// In en, this message translates to:
  /// **'{first} and {second}'**
  String listAnd(String first, String second);

  /// No description provided for @syncUploading.
  ///
  /// In en, this message translates to:
  /// **'Uploading…'**
  String get syncUploading;

  /// No description provided for @syncUploadOver.
  ///
  /// In en, this message translates to:
  /// **'Upload time is over'**
  String get syncUploadOver;

  /// No description provided for @syncUploadUntil.
  ///
  /// In en, this message translates to:
  /// **'Upload possible until {date} {time}'**
  String syncUploadUntil(String date, String time);

  /// No description provided for @syncNotAccepted.
  ///
  /// In en, this message translates to:
  /// **'{items} not accepted'**
  String syncNotAccepted(String items);

  /// No description provided for @syncNoAccess.
  ///
  /// In en, this message translates to:
  /// **'No access to the project'**
  String get syncNoAccess;

  /// No description provided for @syncUpdateApp.
  ///
  /// In en, this message translates to:
  /// **'Update the app'**
  String get syncUpdateApp;

  /// No description provided for @syncWaiting.
  ///
  /// In en, this message translates to:
  /// **'{items} waiting for network'**
  String syncWaiting(String items);

  /// No description provided for @syncNever.
  ///
  /// In en, this message translates to:
  /// **'Not synced yet'**
  String get syncNever;

  /// No description provided for @syncedAt.
  ///
  /// In en, this message translates to:
  /// **'Synced {time}'**
  String syncedAt(String time);

  /// No description provided for @dayList.
  ///
  /// In en, this message translates to:
  /// **'List'**
  String get dayList;

  /// No description provided for @dayMap.
  ///
  /// In en, this message translates to:
  /// **'Map'**
  String get dayMap;

  /// No description provided for @dayEmpty.
  ///
  /// In en, this message translates to:
  /// **'No visits today yet.'**
  String get dayEmpty;

  /// No description provided for @dayEmptyHint.
  ///
  /// In en, this message translates to:
  /// **'Pick an outlet to start a visit.'**
  String get dayEmptyHint;

  /// No description provided for @dayFindOutlet.
  ///
  /// In en, this message translates to:
  /// **'Find an outlet'**
  String get dayFindOutlet;

  /// No description provided for @dayCorrectable.
  ///
  /// In en, this message translates to:
  /// **'Can still be corrected'**
  String get dayCorrectable;

  /// No description provided for @dayPlan.
  ///
  /// In en, this message translates to:
  /// **'Plan for today · {closed} of {total} done'**
  String dayPlan(int closed, int total);

  /// No description provided for @dayOther.
  ///
  /// In en, this message translates to:
  /// **'Outside the plan'**
  String get dayOther;

  /// No description provided for @dayNoForm.
  ///
  /// In en, this message translates to:
  /// **'No visit form for this outlet'**
  String get dayNoForm;

  /// No description provided for @planNotStarted.
  ///
  /// In en, this message translates to:
  /// **'Not started'**
  String get planNotStarted;

  /// No description provided for @planInProgress.
  ///
  /// In en, this message translates to:
  /// **'In progress'**
  String get planInProgress;

  /// No description provided for @planDone.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get planDone;

  /// No description provided for @planCancelled.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get planCancelled;

  /// No description provided for @visitSent.
  ///
  /// In en, this message translates to:
  /// **'Sent'**
  String get visitSent;

  /// No description provided for @visitNotAccepted.
  ///
  /// In en, this message translates to:
  /// **'Not accepted'**
  String get visitNotAccepted;

  /// No description provided for @visitWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting for upload'**
  String get visitWaiting;

  /// No description provided for @visitInProgress.
  ///
  /// In en, this message translates to:
  /// **'In progress'**
  String get visitInProgress;

  /// Instead of an outlet name the phone does not know.
  ///
  /// In en, this message translates to:
  /// **'Outlet'**
  String get outletFallback;

  /// No description provided for @visitStarted.
  ///
  /// In en, this message translates to:
  /// **'Started {time}'**
  String visitStarted(String time);

  /// No description provided for @continueVisit.
  ///
  /// In en, this message translates to:
  /// **'Continue visit'**
  String get continueVisit;

  /// No description provided for @outletsSearch.
  ///
  /// In en, this message translates to:
  /// **'Name, code or address'**
  String get outletsSearch;

  /// No description provided for @outletsMine.
  ///
  /// In en, this message translates to:
  /// **'My outlets'**
  String get outletsMine;

  /// No description provided for @outletsTeam.
  ///
  /// In en, this message translates to:
  /// **'Team'**
  String get outletsTeam;

  /// No description provided for @outletsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No outlets yet. They arrive with the next sync: pull down to sync now.'**
  String get outletsEmpty;

  /// No description provided for @outletsNoMatch.
  ///
  /// In en, this message translates to:
  /// **'No outlet matches the search.'**
  String get outletsNoMatch;

  /// No description provided for @outletNavigateFailed.
  ///
  /// In en, this message translates to:
  /// **'No maps app on the phone could open the way.'**
  String get outletNavigateFailed;

  /// No description provided for @outletTeam.
  ///
  /// In en, this message translates to:
  /// **'An outlet of your team: visits here are done by your team.'**
  String get outletTeam;

  /// No description provided for @outletFinishFirst.
  ///
  /// In en, this message translates to:
  /// **'Finish the visit in progress before starting another.'**
  String get outletFinishFirst;

  /// No description provided for @outletOpenInProgress.
  ///
  /// In en, this message translates to:
  /// **'Open the visit in progress'**
  String get outletOpenInProgress;

  /// No description provided for @outletUpdateRequired.
  ///
  /// In en, this message translates to:
  /// **'Update the app to start new visits. This version is no longer supported.'**
  String get outletUpdateRequired;

  /// No description provided for @outletNoConfig.
  ///
  /// In en, this message translates to:
  /// **'The visit form has not reached the phone yet. Connect to the network and pull down to sync.'**
  String get outletNoConfig;

  /// No description provided for @outletNoTemplate.
  ///
  /// In en, this message translates to:
  /// **'No visit form for this outlet.'**
  String get outletNoTemplate;

  /// No description provided for @outletOutside.
  ///
  /// In en, this message translates to:
  /// **'You are {distance} from the outlet'**
  String outletOutside(String distance);

  /// No description provided for @outletOutsideHint.
  ///
  /// In en, this message translates to:
  /// **'The visit form expects you within {radius}. Check that this is the right outlet.'**
  String outletOutsideHint(String radius);

  /// No description provided for @outletStartAnyway.
  ///
  /// In en, this message translates to:
  /// **'Start anyway'**
  String get outletStartAnyway;

  /// No description provided for @outletNotNow.
  ///
  /// In en, this message translates to:
  /// **'Not now'**
  String get outletNotNow;

  /// No description provided for @outletLocating.
  ///
  /// In en, this message translates to:
  /// **'Getting location…'**
  String get outletLocating;

  /// No description provided for @outletChooseForm.
  ///
  /// In en, this message translates to:
  /// **'Choose the visit form'**
  String get outletChooseForm;

  /// No description provided for @outletStartVisit.
  ///
  /// In en, this message translates to:
  /// **'Start visit'**
  String get outletStartVisit;

  /// No description provided for @outletSkuNotReady.
  ///
  /// In en, this message translates to:
  /// **'The product list has not fully reached the phone yet. Connect to the network and sync.'**
  String get outletSkuNotReady;

  /// No description provided for @outletPlanned.
  ///
  /// In en, this message translates to:
  /// **'In today\'s plan'**
  String get outletPlanned;

  /// No description provided for @outletCode.
  ///
  /// In en, this message translates to:
  /// **'Code {code}'**
  String outletCode(String code);

  /// No description provided for @outletNewTask.
  ///
  /// In en, this message translates to:
  /// **'New task'**
  String get outletNewTask;

  /// No description provided for @outletNavigate.
  ///
  /// In en, this message translates to:
  /// **'Navigate'**
  String get outletNavigate;

  /// No description provided for @lowStorageTitle.
  ///
  /// In en, this message translates to:
  /// **'The phone is almost full'**
  String get lowStorageTitle;

  /// No description provided for @lowStorageFree.
  ///
  /// In en, this message translates to:
  /// **'Less than 500 MB is free. Free some space on the phone.'**
  String get lowStorageFree;

  /// No description provided for @lowStoragePhotos.
  ///
  /// In en, this message translates to:
  /// **'Less than 500 MB is free. {count, plural, =1{1 photo is} other{{count} photos are}} not uploaded yet: connect to the network to send them and free the space.'**
  String lowStoragePhotos(int count);

  /// No description provided for @distanceMetres.
  ///
  /// In en, this message translates to:
  /// **'{metres} m'**
  String distanceMetres(int metres);

  /// No description provided for @distanceKilometres.
  ///
  /// In en, this message translates to:
  /// **'{kilometres} km'**
  String distanceKilometres(double kilometres);

  /// No description provided for @mapNoPlan.
  ///
  /// In en, this message translates to:
  /// **'No planned visits today.'**
  String get mapNoPlan;

  /// No description provided for @mapNoCoordinates.
  ///
  /// In en, this message translates to:
  /// **'The outlets of today\'s plan have no coordinates.'**
  String get mapNoCoordinates;

  /// No description provided for @mapMyLocation.
  ///
  /// In en, this message translates to:
  /// **'My location'**
  String get mapMyLocation;

  /// No description provided for @mapYouAreHere.
  ///
  /// In en, this message translates to:
  /// **'You are here'**
  String get mapYouAreHere;
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) =>
      <String>['en', 'ru'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'en':
      return AppLocalizationsEn();
    case 'ru':
      return AppLocalizationsRu();
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
