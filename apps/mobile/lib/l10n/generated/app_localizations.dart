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
  /// **'Notifications'**
  String get reminderTitle;

  /// No description provided for @reminderBody.
  ///
  /// In en, this message translates to:
  /// **'The app tells you about new tasks and messages and reminds you in the evening if visits are still on the phone. It needs permission to show notifications.'**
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

  /// No description provided for @accountLanguage.
  ///
  /// In en, this message translates to:
  /// **'Language'**
  String get accountLanguage;

  /// No description provided for @settingsTitle.
  ///
  /// In en, this message translates to:
  /// **'Settings'**
  String get settingsTitle;

  /// No description provided for @settingsVersion.
  ///
  /// In en, this message translates to:
  /// **'Version'**
  String get settingsVersion;

  /// No description provided for @settingsVersionValue.
  ///
  /// In en, this message translates to:
  /// **'{version}, build {build}'**
  String settingsVersionValue(String version, String build);

  /// No description provided for @settingsTechInfo.
  ///
  /// In en, this message translates to:
  /// **'Technical information'**
  String get settingsTechInfo;

  /// No description provided for @settingsTechInfoHint.
  ///
  /// In en, this message translates to:
  /// **'For support'**
  String get settingsTechInfoHint;

  /// No description provided for @notificationsTitle.
  ///
  /// In en, this message translates to:
  /// **'Notifications'**
  String get notificationsTitle;

  /// No description provided for @notificationsOsOff.
  ///
  /// In en, this message translates to:
  /// **'Notifications are off on this phone'**
  String get notificationsOsOff;

  /// No description provided for @notificationsOsOffHint.
  ///
  /// In en, this message translates to:
  /// **'Allow them in the phone settings to get new tasks and messages.'**
  String get notificationsOsOffHint;

  /// No description provided for @notificationsOpenSettings.
  ///
  /// In en, this message translates to:
  /// **'Open settings'**
  String get notificationsOpenSettings;

  /// No description provided for @notificationsTasks.
  ///
  /// In en, this message translates to:
  /// **'Tasks'**
  String get notificationsTasks;

  /// No description provided for @notificationsTasksHint.
  ///
  /// In en, this message translates to:
  /// **'A new task from your supervisor'**
  String get notificationsTasksHint;

  /// No description provided for @notificationsChatMessages.
  ///
  /// In en, this message translates to:
  /// **'Chat messages'**
  String get notificationsChatMessages;

  /// No description provided for @notificationsChatMessagesHint.
  ///
  /// In en, this message translates to:
  /// **'Direct, group and team chats'**
  String get notificationsChatMessagesHint;

  /// No description provided for @notificationsAnnouncements.
  ///
  /// In en, this message translates to:
  /// **'Announcements'**
  String get notificationsAnnouncements;

  /// No description provided for @notificationsAnnouncementsHint.
  ///
  /// In en, this message translates to:
  /// **'Always on: the office reaches everyone'**
  String get notificationsAnnouncementsHint;

  /// No description provided for @techInfoHint.
  ///
  /// In en, this message translates to:
  /// **'If something does not work, send this to support. There are no passwords here.'**
  String get techInfoHint;

  /// No description provided for @techInfoShare.
  ///
  /// In en, this message translates to:
  /// **'Share'**
  String get techInfoShare;

  /// No description provided for @techInfoCopy.
  ///
  /// In en, this message translates to:
  /// **'Copy'**
  String get techInfoCopy;

  /// No description provided for @techInfoCopied.
  ///
  /// In en, this message translates to:
  /// **'Copied'**
  String get techInfoCopied;

  /// No description provided for @techInfoSubject.
  ///
  /// In en, this message translates to:
  /// **'OctoSFA: technical information'**
  String get techInfoSubject;

  /// No description provided for @techApp.
  ///
  /// In en, this message translates to:
  /// **'App'**
  String get techApp;

  /// No description provided for @techEnvironment.
  ///
  /// In en, this message translates to:
  /// **'Environment'**
  String get techEnvironment;

  /// No description provided for @techServer.
  ///
  /// In en, this message translates to:
  /// **'Server'**
  String get techServer;

  /// No description provided for @techDeviceId.
  ///
  /// In en, this message translates to:
  /// **'Device ID'**
  String get techDeviceId;

  /// No description provided for @techDevice.
  ///
  /// In en, this message translates to:
  /// **'Device'**
  String get techDevice;

  /// No description provided for @techOs.
  ///
  /// In en, this message translates to:
  /// **'OS'**
  String get techOs;

  /// No description provided for @techLanguage.
  ///
  /// In en, this message translates to:
  /// **'App language'**
  String get techLanguage;

  /// No description provided for @techPhoneLocale.
  ///
  /// In en, this message translates to:
  /// **'Phone language'**
  String get techPhoneLocale;

  /// No description provided for @techTimeZone.
  ///
  /// In en, this message translates to:
  /// **'Time zone'**
  String get techTimeZone;

  /// No description provided for @techPhoneTime.
  ///
  /// In en, this message translates to:
  /// **'Phone time'**
  String get techPhoneTime;

  /// No description provided for @techFreeSpace.
  ///
  /// In en, this message translates to:
  /// **'Free space'**
  String get techFreeSpace;

  /// No description provided for @techFreeSpaceValue.
  ///
  /// In en, this message translates to:
  /// **'{size} GB'**
  String techFreeSpaceValue(String size);

  /// No description provided for @techUnknown.
  ///
  /// In en, this message translates to:
  /// **'unknown'**
  String get techUnknown;

  /// No description provided for @techUser.
  ///
  /// In en, this message translates to:
  /// **'User'**
  String get techUser;

  /// No description provided for @techUserId.
  ///
  /// In en, this message translates to:
  /// **'User ID'**
  String get techUserId;

  /// No description provided for @techProject.
  ///
  /// In en, this message translates to:
  /// **'Project'**
  String get techProject;

  /// No description provided for @techProjectId.
  ///
  /// In en, this message translates to:
  /// **'Project ID'**
  String get techProjectId;

  /// No description provided for @techLastSync.
  ///
  /// In en, this message translates to:
  /// **'Last sync'**
  String get techLastSync;

  /// No description provided for @techWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting to be sent'**
  String get techWaiting;

  /// No description provided for @techRejected.
  ///
  /// In en, this message translates to:
  /// **'Rejected'**
  String get techRejected;

  /// No description provided for @techNothing.
  ///
  /// In en, this message translates to:
  /// **'nothing'**
  String get techNothing;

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

  /// No description provided for @answerBlockNotStarted.
  ///
  /// In en, this message translates to:
  /// **'The block is not started'**
  String get answerBlockNotStarted;

  /// No description provided for @answerTakePhoto.
  ///
  /// In en, this message translates to:
  /// **'Take a photo'**
  String get answerTakePhoto;

  /// No description provided for @answerRequired.
  ///
  /// In en, this message translates to:
  /// **'Not answered'**
  String get answerRequired;

  /// No description provided for @answerPhotosTooFew.
  ///
  /// In en, this message translates to:
  /// **'Take at least {count} photos'**
  String answerPhotosTooFew(int count);

  /// No description provided for @answerPhotosTooMany.
  ///
  /// In en, this message translates to:
  /// **'Too many photos: remove some'**
  String get answerPhotosTooMany;

  /// No description provided for @answerChooseAtLeast.
  ///
  /// In en, this message translates to:
  /// **'Choose at least {count}'**
  String answerChooseAtLeast(int count);

  /// No description provided for @answerChooseAtMost.
  ///
  /// In en, this message translates to:
  /// **'Choose at most {count}'**
  String answerChooseAtMost(int count);

  /// No description provided for @answerAtLeast.
  ///
  /// In en, this message translates to:
  /// **'Must be at least {min}'**
  String answerAtLeast(String min);

  /// No description provided for @answerOnOrAfter.
  ///
  /// In en, this message translates to:
  /// **'Must be on or after {date}'**
  String answerOnOrAfter(String date);

  /// No description provided for @answerTooSmall.
  ///
  /// In en, this message translates to:
  /// **'Too small'**
  String get answerTooSmall;

  /// No description provided for @answerAtMost.
  ///
  /// In en, this message translates to:
  /// **'Must be at most {max}'**
  String answerAtMost(String max);

  /// No description provided for @answerOnOrBefore.
  ///
  /// In en, this message translates to:
  /// **'Must be on or before {date}'**
  String answerOnOrBefore(String date);

  /// No description provided for @answerTooLarge.
  ///
  /// In en, this message translates to:
  /// **'Too large'**
  String get answerTooLarge;

  /// No description provided for @answerTooLong.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{At most 1 character} other{At most {count} characters}}'**
  String answerTooLong(int count);

  /// No description provided for @answerInvalidRange.
  ///
  /// In en, this message translates to:
  /// **'The start is after the end'**
  String get answerInvalidRange;

  /// No description provided for @answerPeriodTooLong.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{At most 1 day} other{At most {count} days}}'**
  String answerPeriodTooLong(int count);

  /// No description provided for @answerWholeNumber.
  ///
  /// In en, this message translates to:
  /// **'Enter a whole number'**
  String get answerWholeNumber;

  /// No description provided for @answerCheck.
  ///
  /// In en, this message translates to:
  /// **'Check the answer'**
  String get answerCheck;

  /// No description provided for @rejectInvalidAnswers.
  ///
  /// In en, this message translates to:
  /// **'Some answers do not match the visit form.'**
  String get rejectInvalidAnswers;

  /// No description provided for @rejectInvalidPhotos.
  ///
  /// In en, this message translates to:
  /// **'The photos do not match the answers of the visit.'**
  String get rejectInvalidPhotos;

  /// No description provided for @rejectOutletNotAssigned.
  ///
  /// In en, this message translates to:
  /// **'The outlet is not assigned to you any more.'**
  String get rejectOutletNotAssigned;

  /// No description provided for @rejectUnknownOutlet.
  ///
  /// In en, this message translates to:
  /// **'The outlet is no longer in the project.'**
  String get rejectUnknownOutlet;

  /// No description provided for @rejectUnknownTemplate.
  ///
  /// In en, this message translates to:
  /// **'The server does not know this visit form.'**
  String get rejectUnknownTemplate;

  /// No description provided for @rejectVisitConflict.
  ///
  /// In en, this message translates to:
  /// **'The server already has a different copy of this visit.'**
  String get rejectVisitConflict;

  /// No description provided for @rejectCorrectionNotSupported.
  ///
  /// In en, this message translates to:
  /// **'The visit cannot be changed after sending.'**
  String get rejectCorrectionNotSupported;

  /// No description provided for @rejectEditWindowClosed.
  ///
  /// In en, this message translates to:
  /// **'The time to correct this visit is over.'**
  String get rejectEditWindowClosed;

  /// No description provided for @rejectInvalidCancellation.
  ///
  /// In en, this message translates to:
  /// **'The cancelled visit could not be recorded.'**
  String get rejectInvalidCancellation;

  /// No description provided for @rejectUnknownCancelReason.
  ///
  /// In en, this message translates to:
  /// **'The server does not know this cancel reason.'**
  String get rejectUnknownCancelReason;

  /// No description provided for @rejectUnknownTask.
  ///
  /// In en, this message translates to:
  /// **'A task of the visit is not yours or not for this outlet.'**
  String get rejectUnknownTask;

  /// No description provided for @rejectInvalidTaskResults.
  ///
  /// In en, this message translates to:
  /// **'The task results do not match the tasks.'**
  String get rejectInvalidTaskResults;

  /// No description provided for @rejectVisit.
  ///
  /// In en, this message translates to:
  /// **'The server did not accept the visit.'**
  String get rejectVisit;

  /// No description provided for @rejectPhotoVisitRejected.
  ///
  /// In en, this message translates to:
  /// **'Its visit was not accepted.'**
  String get rejectPhotoVisitRejected;

  /// No description provided for @rejectPhotoTooLarge.
  ///
  /// In en, this message translates to:
  /// **'The photo file is too large.'**
  String get rejectPhotoTooLarge;

  /// No description provided for @rejectPhotoFileMissing.
  ///
  /// In en, this message translates to:
  /// **'The photo file is missing on this phone.'**
  String get rejectPhotoFileMissing;

  /// No description provided for @rejectPhotoUploadFailed.
  ///
  /// In en, this message translates to:
  /// **'The upload kept failing.'**
  String get rejectPhotoUploadFailed;

  /// No description provided for @rejectPhotoNotFound.
  ///
  /// In en, this message translates to:
  /// **'The server does not expect this photo.'**
  String get rejectPhotoNotFound;

  /// No description provided for @rejectPhotoConflict.
  ///
  /// In en, this message translates to:
  /// **'The server already has a different photo with this id.'**
  String get rejectPhotoConflict;

  /// No description provided for @rejectPhoto.
  ///
  /// In en, this message translates to:
  /// **'The server did not accept the photo.'**
  String get rejectPhoto;

  /// No description provided for @reminderNotificationTitle.
  ///
  /// In en, this message translates to:
  /// **'Visits not uploaded'**
  String get reminderNotificationTitle;

  /// No description provided for @reminderNotificationBody.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Not uploaded: 1 visit. Connect to the network.} other{Not uploaded: {count} visits. Connect to the network.}}'**
  String reminderNotificationBody(int count);

  /// The name of the notification channel in the Android settings.
  ///
  /// In en, this message translates to:
  /// **'Upload reminders'**
  String get reminderChannel;

  /// No description provided for @reminderChannelDescription.
  ///
  /// In en, this message translates to:
  /// **'Visits not uploaded at the end of the day'**
  String get reminderChannelDescription;

  /// No description provided for @pushChannelTasks.
  ///
  /// In en, this message translates to:
  /// **'Tasks'**
  String get pushChannelTasks;

  /// No description provided for @pushChannelTasksDescription.
  ///
  /// In en, this message translates to:
  /// **'New tasks from the supervisor'**
  String get pushChannelTasksDescription;

  /// No description provided for @pushChannelMessages.
  ///
  /// In en, this message translates to:
  /// **'Messages'**
  String get pushChannelMessages;

  /// No description provided for @pushChannelMessagesDescription.
  ///
  /// In en, this message translates to:
  /// **'Messages in chats'**
  String get pushChannelMessagesDescription;

  /// No description provided for @pushChannelAnnouncements.
  ///
  /// In en, this message translates to:
  /// **'Announcements'**
  String get pushChannelAnnouncements;

  /// No description provided for @pushChannelAnnouncementsDescription.
  ///
  /// In en, this message translates to:
  /// **'Messages from the office in «Announcements»'**
  String get pushChannelAnnouncementsDescription;

  /// No description provided for @uploadTitle.
  ///
  /// In en, this message translates to:
  /// **'Upload'**
  String get uploadTitle;

  /// No description provided for @uploadSyncing.
  ///
  /// In en, this message translates to:
  /// **'Syncing…'**
  String get uploadSyncing;

  /// No description provided for @uploadLastSync.
  ///
  /// In en, this message translates to:
  /// **'Last sync: {when}'**
  String uploadLastSync(String when);

  /// No description provided for @uploadDeactivated.
  ///
  /// In en, this message translates to:
  /// **'Your account is deactivated. Connect to the network to send your visits by {when}: after that they are deleted from this phone. Contact your supervisor.'**
  String uploadDeactivated(String when);

  /// No description provided for @uploadNoAccess.
  ///
  /// In en, this message translates to:
  /// **'You have no access to the project. Contact your supervisor.'**
  String get uploadNoAccess;

  /// No description provided for @uploadAppUnsupported.
  ///
  /// In en, this message translates to:
  /// **'This version of the app is no longer supported. What you did is still sent; update the app to start new visits.'**
  String get uploadAppUnsupported;

  /// No description provided for @uploadConfigNewer.
  ///
  /// In en, this message translates to:
  /// **'The project uses a newer visit form. Update the app; until then visits use the previous form.'**
  String get uploadConfigNewer;

  /// No description provided for @uploadWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting to be sent'**
  String get uploadWaiting;

  /// No description provided for @uploadAllSent.
  ///
  /// In en, this message translates to:
  /// **'Everything is sent.'**
  String get uploadAllSent;

  /// No description provided for @uploadPhotosAfterVisits.
  ///
  /// In en, this message translates to:
  /// **'Sent after their visits'**
  String get uploadPhotosAfterVisits;

  /// No description provided for @uploadSentWithNetwork.
  ///
  /// In en, this message translates to:
  /// **'They are sent as soon as there is network.'**
  String get uploadSentWithNetwork;

  /// No description provided for @uploadNotAccepted.
  ///
  /// In en, this message translates to:
  /// **'Not accepted'**
  String get uploadNotAccepted;

  /// No description provided for @uploadRejectedVisit.
  ///
  /// In en, this message translates to:
  /// **'{outlet}, {when}'**
  String uploadRejectedVisit(String outlet, String when);

  /// No description provided for @uploadRejectedPhoto.
  ///
  /// In en, this message translates to:
  /// **'Photo, {when}'**
  String uploadRejectedPhoto(String when);

  /// No description provided for @uploadRejectedKept.
  ///
  /// In en, this message translates to:
  /// **'{days, plural, =1{Contact your supervisor. They stay on this phone for 1 day.} other{Contact your supervisor. They stay on this phone for {days} days.}}'**
  String uploadRejectedKept(int days);

  /// No description provided for @uploadTestDeleteKey.
  ///
  /// In en, this message translates to:
  /// **'Delete database key (test)'**
  String get uploadTestDeleteKey;

  /// No description provided for @uploadTestKeyDeleted.
  ///
  /// In en, this message translates to:
  /// **'Database key deleted'**
  String get uploadTestKeyDeleted;

  /// No description provided for @uploadTestKeyDeletedBody.
  ///
  /// In en, this message translates to:
  /// **'Close the app completely and open it again. It will ask you to sign in to unlock the saved visits.'**
  String get uploadTestKeyDeletedBody;

  /// No description provided for @updateTitle.
  ///
  /// In en, this message translates to:
  /// **'Update the app'**
  String get updateTitle;

  /// No description provided for @updateBody.
  ///
  /// In en, this message translates to:
  /// **'This version of the app is no longer supported. Everything you did is sent. Install the latest version to start new visits.'**
  String get updateBody;

  /// No description provided for @updateVersions.
  ///
  /// In en, this message translates to:
  /// **'Installed {installed}, required {required} or later'**
  String updateVersions(String installed, String required);

  /// No description provided for @updateChecking.
  ///
  /// In en, this message translates to:
  /// **'Checking…'**
  String get updateChecking;

  /// No description provided for @updateCheckAgain.
  ///
  /// In en, this message translates to:
  /// **'Check again'**
  String get updateCheckAgain;

  /// No description provided for @updateOpenStore.
  ///
  /// In en, this message translates to:
  /// **'Update'**
  String get updateOpenStore;

  /// No description provided for @updateAvailable.
  ///
  /// In en, this message translates to:
  /// **'Update available · {version}'**
  String updateAvailable(String version);

  /// No description provided for @updateAvailableHint.
  ///
  /// In en, this message translates to:
  /// **'Install the new version from TestFlight or App Distribution.'**
  String get updateAvailableHint;

  /// No description provided for @dismiss.
  ///
  /// In en, this message translates to:
  /// **'Dismiss'**
  String get dismiss;

  /// No description provided for @blockOptional.
  ///
  /// In en, this message translates to:
  /// **'Optional'**
  String get blockOptional;

  /// No description provided for @blockNoRequired.
  ///
  /// In en, this message translates to:
  /// **'No required questions'**
  String get blockNoRequired;

  /// No description provided for @blockProgress.
  ///
  /// In en, this message translates to:
  /// **'{done} of {total} required'**
  String blockProgress(int done, int total);

  /// No description provided for @blockHasGaps.
  ///
  /// In en, this message translates to:
  /// **'{progress} · has gaps'**
  String blockHasGaps(String progress);

  /// No description provided for @done.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get done;

  /// No description provided for @fieldPrevious.
  ///
  /// In en, this message translates to:
  /// **'Previous field'**
  String get fieldPrevious;

  /// No description provided for @fieldNext.
  ///
  /// In en, this message translates to:
  /// **'Next field'**
  String get fieldNext;

  /// No description provided for @choiceSelected.
  ///
  /// In en, this message translates to:
  /// **'{count} selected'**
  String choiceSelected(int count);

  /// No description provided for @choiceChoose.
  ///
  /// In en, this message translates to:
  /// **'Choose'**
  String get choiceChoose;

  /// No description provided for @search.
  ///
  /// In en, this message translates to:
  /// **'Search'**
  String get search;

  /// No description provided for @nothingFound.
  ///
  /// In en, this message translates to:
  /// **'Nothing found'**
  String get nothingFound;

  /// No description provided for @choiceDone.
  ///
  /// In en, this message translates to:
  /// **'Done · {count} selected'**
  String choiceDone(int count);

  /// No description provided for @dateLabel.
  ///
  /// In en, this message translates to:
  /// **'Date'**
  String get dateLabel;

  /// No description provided for @dateFrom.
  ///
  /// In en, this message translates to:
  /// **'From'**
  String get dateFrom;

  /// No description provided for @dateTo.
  ///
  /// In en, this message translates to:
  /// **'To'**
  String get dateTo;

  /// No description provided for @dateNotSet.
  ///
  /// In en, this message translates to:
  /// **'{label}: not set'**
  String dateNotSet(String label);

  /// No description provided for @dateSet.
  ///
  /// In en, this message translates to:
  /// **'{label}: {date}'**
  String dateSet(String label, String date);

  /// No description provided for @clear.
  ///
  /// In en, this message translates to:
  /// **'Clear'**
  String get clear;

  /// No description provided for @numberLess.
  ///
  /// In en, this message translates to:
  /// **'Less'**
  String get numberLess;

  /// No description provided for @numberMore.
  ///
  /// In en, this message translates to:
  /// **'More'**
  String get numberMore;

  /// No description provided for @photoUploaded.
  ///
  /// In en, this message translates to:
  /// **'Uploaded'**
  String get photoUploaded;

  /// No description provided for @photoLabel.
  ///
  /// In en, this message translates to:
  /// **'Photo, {status}'**
  String photoLabel(String status);

  /// No description provided for @takePhoto.
  ///
  /// In en, this message translates to:
  /// **'Take a photo'**
  String get takePhoto;

  /// No description provided for @cameraDenied.
  ///
  /// In en, this message translates to:
  /// **'The app has no access to the camera. Allow it in the phone settings.'**
  String get cameraDenied;

  /// No description provided for @cameraUnavailable.
  ///
  /// In en, this message translates to:
  /// **'The camera is not available.'**
  String get cameraUnavailable;

  /// No description provided for @cameraClose.
  ///
  /// In en, this message translates to:
  /// **'Close the camera'**
  String get cameraClose;

  /// No description provided for @cameraRetake.
  ///
  /// In en, this message translates to:
  /// **'Retake'**
  String get cameraRetake;

  /// No description provided for @cameraShutter.
  ///
  /// In en, this message translates to:
  /// **'Take the photo'**
  String get cameraShutter;

  /// No description provided for @cameraSaved.
  ///
  /// In en, this message translates to:
  /// **'{count} saved'**
  String cameraSaved(int count);

  /// No description provided for @cameraSavedOf.
  ///
  /// In en, this message translates to:
  /// **'{count} of {limit} saved'**
  String cameraSavedOf(int count, int limit);

  /// No description provided for @tasksTitle.
  ///
  /// In en, this message translates to:
  /// **'Tasks'**
  String get tasksTitle;

  /// No description provided for @taskDue.
  ///
  /// In en, this message translates to:
  /// **'Due {date}'**
  String taskDue(String date);

  /// No description provided for @taskPhotoRequired.
  ///
  /// In en, this message translates to:
  /// **'Photo required'**
  String get taskPhotoRequired;

  /// No description provided for @taskCancelled.
  ///
  /// In en, this message translates to:
  /// **'Cancelled'**
  String get taskCancelled;

  /// No description provided for @taskExample.
  ///
  /// In en, this message translates to:
  /// **'Example'**
  String get taskExample;

  /// No description provided for @taskExampleMissing.
  ///
  /// In en, this message translates to:
  /// **'The example photo has not reached the phone yet. Sync to get it.'**
  String get taskExampleMissing;

  /// No description provided for @taskDone.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get taskDone;

  /// No description provided for @taskNotDone.
  ///
  /// In en, this message translates to:
  /// **'Not done'**
  String get taskNotDone;

  /// No description provided for @taskComment.
  ///
  /// In en, this message translates to:
  /// **'Comment'**
  String get taskComment;

  /// No description provided for @taskExamplePhoto.
  ///
  /// In en, this message translates to:
  /// **'Example photo'**
  String get taskExamplePhoto;

  /// No description provided for @blockNotApplicable.
  ///
  /// In en, this message translates to:
  /// **'This block does not apply to this visit.'**
  String get blockNotApplicable;

  /// No description provided for @blockBack.
  ///
  /// In en, this message translates to:
  /// **'Back to the visit'**
  String get blockBack;

  /// No description provided for @blockNext.
  ///
  /// In en, this message translates to:
  /// **'Next block'**
  String get blockNext;

  /// No description provided for @questionRequired.
  ///
  /// In en, this message translates to:
  /// **'Required'**
  String get questionRequired;

  /// No description provided for @photoLimitMin.
  ///
  /// In en, this message translates to:
  /// **'At least {min}'**
  String photoLimitMin(int min);

  /// No description provided for @photoLimitMax.
  ///
  /// In en, this message translates to:
  /// **'Up to {max}'**
  String photoLimitMax(int max);

  /// No description provided for @photoLimitMinMax.
  ///
  /// In en, this message translates to:
  /// **'At least {min}, up to {max}'**
  String photoLimitMinMax(int min, int max);

  /// No description provided for @galleryFailed.
  ///
  /// In en, this message translates to:
  /// **'The gallery could not be opened.'**
  String get galleryFailed;

  /// No description provided for @photoSourceCamera.
  ///
  /// In en, this message translates to:
  /// **'Camera'**
  String get photoSourceCamera;

  /// No description provided for @photoSourceGallery.
  ///
  /// In en, this message translates to:
  /// **'Gallery'**
  String get photoSourceGallery;

  /// No description provided for @photoTitle.
  ///
  /// In en, this message translates to:
  /// **'Photo'**
  String get photoTitle;

  /// No description provided for @photoGone.
  ///
  /// In en, this message translates to:
  /// **'The photo is uploaded and no longer on the phone.'**
  String get photoGone;

  /// No description provided for @photoDelete.
  ///
  /// In en, this message translates to:
  /// **'Delete photo'**
  String get photoDelete;

  /// No description provided for @visitEditWindowOver.
  ///
  /// In en, this message translates to:
  /// **'The time to correct this visit is over.'**
  String get visitEditWindowOver;

  /// No description provided for @visitPhotoFailed.
  ///
  /// In en, this message translates to:
  /// **'The photo could not be saved. Take it again.'**
  String get visitPhotoFailed;

  /// No description provided for @visitTaskPhotoNeeded.
  ///
  /// In en, this message translates to:
  /// **'This task needs a photo. Take one, then mark it done.'**
  String get visitTaskPhotoNeeded;

  /// No description provided for @visitFinishFailed.
  ///
  /// In en, this message translates to:
  /// **'The visit could not be finished. Try again.'**
  String get visitFinishFailed;

  /// No description provided for @visitCancelFailed.
  ///
  /// In en, this message translates to:
  /// **'The visit could not be cancelled. Try again.'**
  String get visitCancelFailed;

  /// No description provided for @visitTitle.
  ///
  /// In en, this message translates to:
  /// **'Visit'**
  String get visitTitle;

  /// No description provided for @visitMissing.
  ///
  /// In en, this message translates to:
  /// **'This visit cannot be opened: its form is not on the phone. Sync and try again.'**
  String get visitMissing;

  /// No description provided for @visitCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel visit'**
  String get visitCancel;

  /// No description provided for @visitCorrecting.
  ///
  /// In en, this message translates to:
  /// **'Correcting the visit. Finish it again to send the correction.'**
  String get visitCorrecting;

  /// No description provided for @visitNoLocation.
  ///
  /// In en, this message translates to:
  /// **'Started without location'**
  String get visitNoLocation;

  /// No description provided for @visitEdit.
  ///
  /// In en, this message translates to:
  /// **'Edit visit'**
  String get visitEdit;

  /// No description provided for @visitFinishing.
  ///
  /// In en, this message translates to:
  /// **'Finishing…'**
  String get visitFinishing;

  /// No description provided for @visitCancelling.
  ///
  /// In en, this message translates to:
  /// **'Cancelling…'**
  String get visitCancelling;

  /// No description provided for @visitFinish.
  ///
  /// In en, this message translates to:
  /// **'Finish visit'**
  String get visitFinish;

  /// No description provided for @visitFinishTitle.
  ///
  /// In en, this message translates to:
  /// **'Finish the visit?'**
  String get visitFinishTitle;

  /// No description provided for @visitFinishCorrection.
  ///
  /// In en, this message translates to:
  /// **'The correction will be sent as soon as there is network.'**
  String get visitFinishCorrection;

  /// No description provided for @visitFinishSend.
  ///
  /// In en, this message translates to:
  /// **'It will be sent as soon as there is network.'**
  String get visitFinishSend;

  /// No description provided for @visitNotYet.
  ///
  /// In en, this message translates to:
  /// **'Not yet'**
  String get visitNotYet;

  /// No description provided for @visitGapsTitle.
  ///
  /// In en, this message translates to:
  /// **'Fill these in to finish the visit'**
  String get visitGapsTitle;

  /// No description provided for @visitGap.
  ///
  /// In en, this message translates to:
  /// **'{block} → {question}'**
  String visitGap(String block, String question);

  /// No description provided for @visitProductGaps.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 product has gaps} other{{count} products have gaps}}'**
  String visitProductGaps(int count);

  /// No description provided for @visitElapsed.
  ///
  /// In en, this message translates to:
  /// **'In the visit for {duration}'**
  String visitElapsed(String duration);

  /// No description provided for @durationUnderMinute.
  ///
  /// In en, this message translates to:
  /// **'less than a minute'**
  String get durationUnderMinute;

  /// No description provided for @durationMinutes.
  ///
  /// In en, this message translates to:
  /// **'{minutes} min'**
  String durationMinutes(int minutes);

  /// No description provided for @visitCancelledAt.
  ///
  /// In en, this message translates to:
  /// **'Cancelled at {time}: {reason}'**
  String visitCancelledAt(String time, String reason);

  /// No description provided for @visitFinishedAt.
  ///
  /// In en, this message translates to:
  /// **'Finished at {time}'**
  String visitFinishedAt(String time);

  /// No description provided for @visitTook.
  ///
  /// In en, this message translates to:
  /// **'Took {duration}'**
  String visitTook(String duration);

  /// No description provided for @visitCorrectedAt.
  ///
  /// In en, this message translates to:
  /// **'Corrected at {time}'**
  String visitCorrectedAt(String time);

  /// No description provided for @visitRejected.
  ///
  /// In en, this message translates to:
  /// **'Not accepted: {reason}'**
  String visitRejected(String reason);

  /// No description provided for @visitCancelledReadOnly.
  ///
  /// In en, this message translates to:
  /// **'A cancelled visit cannot be changed.'**
  String get visitCancelledReadOnly;

  /// No description provided for @visitReadOnly.
  ///
  /// In en, this message translates to:
  /// **'This visit can no longer be changed.'**
  String get visitReadOnly;

  /// No description provided for @visitEditUntil.
  ///
  /// In en, this message translates to:
  /// **'You can correct it until {when}.'**
  String visitEditUntil(String when);

  /// No description provided for @cancelTitle.
  ///
  /// In en, this message translates to:
  /// **'Cancel the visit?'**
  String get cancelTitle;

  /// No description provided for @cancelBody.
  ///
  /// In en, this message translates to:
  /// **'Its answers and photos are deleted from the phone. The cancellation with its reason is sent to the server.'**
  String get cancelBody;

  /// No description provided for @cancelNoReasons.
  ///
  /// In en, this message translates to:
  /// **'The cancel reasons have not reached the phone yet. Connect to the network and sync.'**
  String get cancelNoReasons;

  /// No description provided for @cancelWhy.
  ///
  /// In en, this message translates to:
  /// **'Why?'**
  String get cancelWhy;

  /// No description provided for @cancelComment.
  ///
  /// In en, this message translates to:
  /// **'Comment (optional)'**
  String get cancelComment;

  /// No description provided for @cancelKeep.
  ///
  /// In en, this message translates to:
  /// **'Keep the visit'**
  String get cancelKeep;

  /// No description provided for @skuNoProducts.
  ///
  /// In en, this message translates to:
  /// **'There are no products to check at this outlet.'**
  String get skuNoProducts;

  /// No description provided for @skuMarkRest.
  ///
  /// In en, this message translates to:
  /// **'Mark the rest: on shelf'**
  String get skuMarkRest;

  /// No description provided for @skuNoMatch.
  ///
  /// In en, this message translates to:
  /// **'No products match the filters.'**
  String get skuNoMatch;

  /// No description provided for @skuOtherCategory.
  ///
  /// In en, this message translates to:
  /// **'Other'**
  String get skuOtherCategory;

  /// No description provided for @skuAllAnswered.
  ///
  /// In en, this message translates to:
  /// **'Every product in the list is answered.'**
  String get skuAllAnswered;

  /// No description provided for @skuMarkTitle.
  ///
  /// In en, this message translates to:
  /// **'Mark {products} as on the shelf?'**
  String skuMarkTitle(String products);

  /// No description provided for @skuMarkBody.
  ///
  /// In en, this message translates to:
  /// **'«{question}» becomes «Yes» for every product of this list without an answer. You can undo it for {seconds} seconds.'**
  String skuMarkBody(String question, int seconds);

  /// No description provided for @skuMark.
  ///
  /// In en, this message translates to:
  /// **'Mark'**
  String get skuMark;

  /// No description provided for @skuMarked.
  ///
  /// In en, this message translates to:
  /// **'Marked {products}.'**
  String skuMarked(String products);

  /// No description provided for @undo.
  ///
  /// In en, this message translates to:
  /// **'Undo'**
  String get undo;

  /// No description provided for @countProducts.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 product} other{{count} products}}'**
  String countProducts(int count);

  /// No description provided for @skuFilled.
  ///
  /// In en, this message translates to:
  /// **'Filled {done} of {total}'**
  String skuFilled(int done, int total);

  /// No description provided for @skuSearch.
  ///
  /// In en, this message translates to:
  /// **'Name or code'**
  String get skuSearch;

  /// No description provided for @skuFilterAll.
  ///
  /// In en, this message translates to:
  /// **'All'**
  String get skuFilterAll;

  /// No description provided for @skuFilterUnfilled.
  ///
  /// In en, this message translates to:
  /// **'Not filled'**
  String get skuFilterUnfilled;

  /// No description provided for @skuFilterGaps.
  ///
  /// In en, this message translates to:
  /// **'With gaps'**
  String get skuFilterGaps;

  /// No description provided for @skuBrand.
  ///
  /// In en, this message translates to:
  /// **'Brand'**
  String get skuBrand;

  /// No description provided for @skuCategory.
  ///
  /// In en, this message translates to:
  /// **'Category'**
  String get skuCategory;

  /// No description provided for @skuChipValue.
  ///
  /// In en, this message translates to:
  /// **'{name}: {value}'**
  String skuChipValue(String name, String value);

  /// No description provided for @skuAny.
  ///
  /// In en, this message translates to:
  /// **'Any'**
  String get skuAny;

  /// No description provided for @skuRowNotFilled.
  ///
  /// In en, this message translates to:
  /// **'Not filled'**
  String get skuRowNotFilled;

  /// No description provided for @skuRowFilled.
  ///
  /// In en, this message translates to:
  /// **'Filled'**
  String get skuRowFilled;

  /// No description provided for @skuRowGap.
  ///
  /// In en, this message translates to:
  /// **'Has a gap'**
  String get skuRowGap;

  /// No description provided for @lastPrice.
  ///
  /// In en, this message translates to:
  /// **'Last time: {price}'**
  String lastPrice(String price);

  /// No description provided for @yes.
  ///
  /// In en, this message translates to:
  /// **'Yes'**
  String get yes;

  /// No description provided for @no.
  ///
  /// In en, this message translates to:
  /// **'No'**
  String get no;

  /// No description provided for @teamPeople.
  ///
  /// In en, this message translates to:
  /// **'People'**
  String get teamPeople;

  /// No description provided for @teamTasks.
  ///
  /// In en, this message translates to:
  /// **'Tasks ({count})'**
  String teamTasks(int count);

  /// No description provided for @teamAsOf.
  ///
  /// In en, this message translates to:
  /// **'Data as of {time}'**
  String teamAsOf(String time);

  /// No description provided for @teamEmpty.
  ///
  /// In en, this message translates to:
  /// **'No one in your team yet. The project admin sets who reports to you.'**
  String get teamEmpty;

  /// No description provided for @teamTasksEmpty.
  ///
  /// In en, this message translates to:
  /// **'No tasks yet. Set one with «New task».'**
  String get teamTasksEmpty;

  /// No description provided for @teamSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Supervisor'**
  String get teamSupervisor;

  /// No description provided for @teamPlannedDone.
  ///
  /// In en, this message translates to:
  /// **'{done} of {planned} planned'**
  String teamPlannedDone(int done, int planned);

  /// No description provided for @teamUnplanned.
  ///
  /// In en, this message translates to:
  /// **'{count} outside the plan'**
  String teamUnplanned(int count);

  /// No description provided for @teamOutsideGeofence.
  ///
  /// In en, this message translates to:
  /// **'{count} outside the geofence'**
  String teamOutsideGeofence(int count);

  /// No description provided for @teamNoVisits.
  ///
  /// In en, this message translates to:
  /// **'No visits today'**
  String get teamNoVisits;

  /// No description provided for @teamLastVisit.
  ///
  /// In en, this message translates to:
  /// **'Last visit: {outlet}, {time}'**
  String teamLastVisit(String outlet, String time);

  /// No description provided for @teamOutletUnknownLower.
  ///
  /// In en, this message translates to:
  /// **'outlet not on the phone'**
  String get teamOutletUnknownLower;

  /// No description provided for @teamNeverSynced.
  ///
  /// In en, this message translates to:
  /// **'Has not synced yet'**
  String get teamNeverSynced;

  /// No description provided for @teamNoSyncSince.
  ///
  /// In en, this message translates to:
  /// **'No sync since {when}'**
  String teamNoSyncSince(String when);

  /// No description provided for @taskStateWaiting.
  ///
  /// In en, this message translates to:
  /// **'Waiting for network'**
  String get taskStateWaiting;

  /// No description provided for @taskStateOpen.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get taskStateOpen;

  /// No description provided for @taskStateExpired.
  ///
  /// In en, this message translates to:
  /// **'Expired'**
  String get taskStateExpired;

  /// No description provided for @taskStateRejected.
  ///
  /// In en, this message translates to:
  /// **'Not accepted'**
  String get taskStateRejected;

  /// No description provided for @taskOutletUnknown.
  ///
  /// In en, this message translates to:
  /// **'Outlet not on the phone'**
  String get taskOutletUnknown;

  /// No description provided for @taskNotInTeam.
  ///
  /// In en, this message translates to:
  /// **'Not in your team'**
  String get taskNotInTeam;

  /// No description provided for @taskChangePending.
  ///
  /// In en, this message translates to:
  /// **'change waiting for network'**
  String get taskChangePending;

  /// No description provided for @memberPlanToday.
  ///
  /// In en, this message translates to:
  /// **'Plan for today'**
  String get memberPlanToday;

  /// No description provided for @memberNewTaskHere.
  ///
  /// In en, this message translates to:
  /// **'New task here'**
  String get memberNewTaskHere;

  /// No description provided for @memberNoTasks.
  ///
  /// In en, this message translates to:
  /// **'No tasks.'**
  String get memberNoTasks;

  /// No description provided for @memberOpenTasks.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 open task} other{{count} open tasks}}'**
  String memberOpenTasks(int count);

  /// No description provided for @setTaskCancelTitle.
  ///
  /// In en, this message translates to:
  /// **'Cancel the task?'**
  String get setTaskCancelTitle;

  /// No description provided for @setTaskCancelBody.
  ///
  /// In en, this message translates to:
  /// **'The task disappears from the phone of the person who does it after their next sync.'**
  String get setTaskCancelBody;

  /// No description provided for @setTaskKeep.
  ///
  /// In en, this message translates to:
  /// **'Keep it'**
  String get setTaskKeep;

  /// No description provided for @setTaskCancel.
  ///
  /// In en, this message translates to:
  /// **'Cancel task'**
  String get setTaskCancel;

  /// No description provided for @setTaskTitle.
  ///
  /// In en, this message translates to:
  /// **'Task'**
  String get setTaskTitle;

  /// No description provided for @setTaskChangePending.
  ///
  /// In en, this message translates to:
  /// **'The change is on the phone and goes with the next sync.'**
  String get setTaskChangePending;

  /// No description provided for @setTaskChange.
  ///
  /// In en, this message translates to:
  /// **'Change text or due date'**
  String get setTaskChange;

  /// No description provided for @taskRejectAssignee.
  ///
  /// In en, this message translates to:
  /// **'The person is no longer in the project. Set the task again to someone else.'**
  String get taskRejectAssignee;

  /// No description provided for @taskRejectOutlet.
  ///
  /// In en, this message translates to:
  /// **'The outlet is no longer active. Set the task again at another outlet.'**
  String get taskRejectOutlet;

  /// No description provided for @taskRejectNotInTeam.
  ///
  /// In en, this message translates to:
  /// **'The person is no longer in your team.'**
  String get taskRejectNotInTeam;

  /// No description provided for @taskRejectConflict.
  ///
  /// In en, this message translates to:
  /// **'A task with this id already exists. Set it again.'**
  String get taskRejectConflict;

  /// No description provided for @taskReject.
  ///
  /// In en, this message translates to:
  /// **'The server did not accept the task.'**
  String get taskReject;

  /// No description provided for @taskMe.
  ///
  /// In en, this message translates to:
  /// **'Me'**
  String get taskMe;

  /// No description provided for @taskFormNew.
  ///
  /// In en, this message translates to:
  /// **'New task'**
  String get taskFormNew;

  /// No description provided for @taskFormChange.
  ///
  /// In en, this message translates to:
  /// **'Change task'**
  String get taskFormChange;

  /// No description provided for @taskFormSaveFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not save the task. Try again.'**
  String get taskFormSaveFailed;

  /// No description provided for @taskFormSet.
  ///
  /// In en, this message translates to:
  /// **'Set task'**
  String get taskFormSet;

  /// No description provided for @save.
  ///
  /// In en, this message translates to:
  /// **'Save'**
  String get save;

  /// No description provided for @taskFormWho.
  ///
  /// In en, this message translates to:
  /// **'Who'**
  String get taskFormWho;

  /// No description provided for @taskFormChooseWho.
  ///
  /// In en, this message translates to:
  /// **'Choose who does it'**
  String get taskFormChooseWho;

  /// No description provided for @taskFormWhoError.
  ///
  /// In en, this message translates to:
  /// **'Choose who does the task.'**
  String get taskFormWhoError;

  /// No description provided for @taskFormOutlet.
  ///
  /// In en, this message translates to:
  /// **'Outlet'**
  String get taskFormOutlet;

  /// No description provided for @taskFormChooseOutlet.
  ///
  /// In en, this message translates to:
  /// **'Choose the outlet'**
  String get taskFormChooseOutlet;

  /// No description provided for @taskFormOutletError.
  ///
  /// In en, this message translates to:
  /// **'Choose the outlet.'**
  String get taskFormOutletError;

  /// No description provided for @taskFormDue.
  ///
  /// In en, this message translates to:
  /// **'Due'**
  String get taskFormDue;

  /// No description provided for @taskFormWhat.
  ///
  /// In en, this message translates to:
  /// **'What to do'**
  String get taskFormWhat;

  /// No description provided for @taskFormWhatError.
  ///
  /// In en, this message translates to:
  /// **'Write what to do.'**
  String get taskFormWhatError;

  /// No description provided for @taskFormPhotoHint.
  ///
  /// In en, this message translates to:
  /// **'The task can be marked done only with a photo.'**
  String get taskFormPhotoHint;

  /// No description provided for @taskFormExample.
  ///
  /// In en, this message translates to:
  /// **'Example photo (optional)'**
  String get taskFormExample;

  /// No description provided for @remove.
  ///
  /// In en, this message translates to:
  /// **'Remove'**
  String get remove;

  /// No description provided for @tabChats.
  ///
  /// In en, this message translates to:
  /// **'Chats'**
  String get tabChats;

  /// No description provided for @chatsSearch.
  ///
  /// In en, this message translates to:
  /// **'Search by name or chat'**
  String get chatsSearch;

  /// No description provided for @chatsNew.
  ///
  /// In en, this message translates to:
  /// **'New chat'**
  String get chatsNew;

  /// No description provided for @chatsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No chats yet. Start one with «New chat».'**
  String get chatsEmpty;

  /// No description provided for @chatsNothingFound.
  ///
  /// In en, this message translates to:
  /// **'No chats with this name.'**
  String get chatsNothingFound;

  /// No description provided for @chatsOffline.
  ///
  /// In en, this message translates to:
  /// **'Chats load when the phone is online.'**
  String get chatsOffline;

  /// No description provided for @chatsDisabled.
  ///
  /// In en, this message translates to:
  /// **'The messenger is turned off in this project.'**
  String get chatsDisabled;

  /// No description provided for @chatsError.
  ///
  /// In en, this message translates to:
  /// **'Could not load the chats. Pull down to try again.'**
  String get chatsError;

  /// No description provided for @chatAnnouncements.
  ///
  /// In en, this message translates to:
  /// **'Announcements'**
  String get chatAnnouncements;

  /// No description provided for @chatTeamOf.
  ///
  /// In en, this message translates to:
  /// **'Team · {name}'**
  String chatTeamOf(String name);

  /// No description provided for @chatTeam.
  ///
  /// In en, this message translates to:
  /// **'Team'**
  String get chatTeam;

  /// No description provided for @chatGroup.
  ///
  /// In en, this message translates to:
  /// **'Group'**
  String get chatGroup;

  /// No description provided for @chatFormerMember.
  ///
  /// In en, this message translates to:
  /// **'Former member'**
  String get chatFormerMember;

  /// No description provided for @chatYou.
  ///
  /// In en, this message translates to:
  /// **'You'**
  String get chatYou;

  /// No description provided for @chatPreview.
  ///
  /// In en, this message translates to:
  /// **'{author}: {text}'**
  String chatPreview(String author, String text);

  /// No description provided for @chatNoMessages.
  ///
  /// In en, this message translates to:
  /// **'No messages yet'**
  String get chatNoMessages;

  /// No description provided for @chatMessageDeleted.
  ///
  /// In en, this message translates to:
  /// **'Message deleted'**
  String get chatMessageDeleted;

  /// No description provided for @chatEntityOutlet.
  ///
  /// In en, this message translates to:
  /// **'Outlet'**
  String get chatEntityOutlet;

  /// No description provided for @chatEntityVisit.
  ///
  /// In en, this message translates to:
  /// **'Visit'**
  String get chatEntityVisit;

  /// No description provided for @chatEntityTask.
  ///
  /// In en, this message translates to:
  /// **'Task'**
  String get chatEntityTask;

  /// No description provided for @chatToday.
  ///
  /// In en, this message translates to:
  /// **'Today'**
  String get chatToday;

  /// No description provided for @chatYesterday.
  ///
  /// In en, this message translates to:
  /// **'Yesterday'**
  String get chatYesterday;

  /// No description provided for @chatAnnouncementsSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Project channel · only the office writes'**
  String get chatAnnouncementsSubtitle;

  /// No description provided for @chatMessageHint.
  ///
  /// In en, this message translates to:
  /// **'Message'**
  String get chatMessageHint;

  /// No description provided for @chatSend.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get chatSend;

  /// No description provided for @chatReplyTo.
  ///
  /// In en, this message translates to:
  /// **'Reply: {name}'**
  String chatReplyTo(String name);

  /// No description provided for @chatCancelReply.
  ///
  /// In en, this message translates to:
  /// **'Cancel reply'**
  String get chatCancelReply;

  /// No description provided for @chatReply.
  ///
  /// In en, this message translates to:
  /// **'Reply'**
  String get chatReply;

  /// No description provided for @chatCopy.
  ///
  /// In en, this message translates to:
  /// **'Copy'**
  String get chatCopy;

  /// No description provided for @chatDelete.
  ///
  /// In en, this message translates to:
  /// **'Delete'**
  String get chatDelete;

  /// No description provided for @chatCopied.
  ///
  /// In en, this message translates to:
  /// **'Copied'**
  String get chatCopied;

  /// No description provided for @chatDeleteFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not delete the message. Try again when the phone is online.'**
  String get chatDeleteFailed;

  /// No description provided for @chatSending.
  ///
  /// In en, this message translates to:
  /// **'Sending'**
  String get chatSending;

  /// No description provided for @chatNotSent.
  ///
  /// In en, this message translates to:
  /// **'Not sent'**
  String get chatNotSent;

  /// No description provided for @chatRetry.
  ///
  /// In en, this message translates to:
  /// **'Retry'**
  String get chatRetry;

  /// No description provided for @chatDelivered.
  ///
  /// In en, this message translates to:
  /// **'Delivered'**
  String get chatDelivered;

  /// No description provided for @chatRead.
  ///
  /// In en, this message translates to:
  /// **'Read'**
  String get chatRead;

  /// No description provided for @chatReadBy.
  ///
  /// In en, this message translates to:
  /// **'Read by {count} of {total}'**
  String chatReadBy(int count, int total);

  /// No description provided for @chatOffline.
  ///
  /// In en, this message translates to:
  /// **'No connection'**
  String get chatOffline;

  /// No description provided for @chatOfflineBody.
  ///
  /// In en, this message translates to:
  /// **'Messages go by themselves when the network is back, while the app is open. Visits are not held up.'**
  String get chatOfflineBody;

  /// No description provided for @chatOnlyOffice.
  ///
  /// In en, this message translates to:
  /// **'Only the office can write in this channel'**
  String get chatOnlyOffice;

  /// No description provided for @chatWriteOffice.
  ///
  /// In en, this message translates to:
  /// **'Message the office'**
  String get chatWriteOffice;

  /// No description provided for @chatNoOffice.
  ///
  /// In en, this message translates to:
  /// **'There is no one in the office to write to yet.'**
  String get chatNoOffice;

  /// No description provided for @chatClosed.
  ///
  /// In en, this message translates to:
  /// **'The conversation is closed: you are no longer in one team.'**
  String get chatClosed;

  /// No description provided for @chatReadOnly.
  ///
  /// In en, this message translates to:
  /// **'This chat is read-only.'**
  String get chatReadOnly;

  /// No description provided for @chatNotFound.
  ///
  /// In en, this message translates to:
  /// **'This chat is not available to you any more.'**
  String get chatNotFound;

  /// No description provided for @chatLoadOffline.
  ///
  /// In en, this message translates to:
  /// **'The chat opens when the phone is online.'**
  String get chatLoadOffline;

  /// No description provided for @chatLoadError.
  ///
  /// In en, this message translates to:
  /// **'Could not open the chat. Try again later.'**
  String get chatLoadError;

  /// No description provided for @chatContactsEmpty.
  ///
  /// In en, this message translates to:
  /// **'No one to write to yet.'**
  String get chatContactsEmpty;

  /// No description provided for @chatPickOffice.
  ///
  /// In en, this message translates to:
  /// **'Whom to write to'**
  String get chatPickOffice;

  /// No description provided for @chatRoleProjectAdmin.
  ///
  /// In en, this message translates to:
  /// **'Project admin'**
  String get chatRoleProjectAdmin;

  /// No description provided for @chatRoleSupervisor.
  ///
  /// In en, this message translates to:
  /// **'Supervisor'**
  String get chatRoleSupervisor;

  /// No description provided for @chatRoleFieldWorker.
  ///
  /// In en, this message translates to:
  /// **'Field worker'**
  String get chatRoleFieldWorker;

  /// No description provided for @chatMembers.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, one{{count} member} other{{count} members}}'**
  String chatMembers(int count);

  /// No description provided for @chatAttach.
  ///
  /// In en, this message translates to:
  /// **'Attach'**
  String get chatAttach;

  /// No description provided for @chatAttachCamera.
  ///
  /// In en, this message translates to:
  /// **'Camera'**
  String get chatAttachCamera;

  /// No description provided for @chatAttachGallery.
  ///
  /// In en, this message translates to:
  /// **'Gallery'**
  String get chatAttachGallery;

  /// No description provided for @chatAttachFile.
  ///
  /// In en, this message translates to:
  /// **'File: PDF, Excel, CSV'**
  String get chatAttachFile;

  /// No description provided for @chatAttachLimit.
  ///
  /// In en, this message translates to:
  /// **'Up to {count} photos and files in one message.'**
  String chatAttachLimit(int count);

  /// No description provided for @chatRemoveAttachment.
  ///
  /// In en, this message translates to:
  /// **'Remove'**
  String get chatRemoveAttachment;

  /// No description provided for @chatPhotoTooLarge.
  ///
  /// In en, this message translates to:
  /// **'The photo is larger than 2 MB.'**
  String get chatPhotoTooLarge;

  /// No description provided for @chatFileTooLarge.
  ///
  /// In en, this message translates to:
  /// **'«{name}» is larger than 20 MB.'**
  String chatFileTooLarge(String name);

  /// No description provided for @chatFileWrongType.
  ///
  /// In en, this message translates to:
  /// **'«{name}»: only PDF, Excel and CSV files can be sent.'**
  String chatFileWrongType(String name);

  /// No description provided for @chatPhotoUnreadable.
  ///
  /// In en, this message translates to:
  /// **'Could not read the picture.'**
  String get chatPhotoUnreadable;

  /// No description provided for @chatPhoto.
  ///
  /// In en, this message translates to:
  /// **'Photo'**
  String get chatPhoto;

  /// No description provided for @chatPhotos.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, one{{count} photo} other{{count} photos}}'**
  String chatPhotos(int count);

  /// No description provided for @chatAttachment.
  ///
  /// In en, this message translates to:
  /// **'Attachment'**
  String get chatAttachment;

  /// No description provided for @chatExpired.
  ///
  /// In en, this message translates to:
  /// **'Deleted after the storage period'**
  String get chatExpired;

  /// No description provided for @chatSizeKb.
  ///
  /// In en, this message translates to:
  /// **'{size} KB'**
  String chatSizeKb(String size);

  /// No description provided for @chatSizeMb.
  ///
  /// In en, this message translates to:
  /// **'{size} MB'**
  String chatSizeMb(String size);

  /// No description provided for @chatFileOpenFailed.
  ///
  /// In en, this message translates to:
  /// **'Could not open the file. Try again when the phone is online.'**
  String get chatFileOpenFailed;

  /// No description provided for @chatPhotoFailed.
  ///
  /// In en, this message translates to:
  /// **'The photo did not load. Tap to try again.'**
  String get chatPhotoFailed;

  /// No description provided for @chatCardUnavailable.
  ///
  /// In en, this message translates to:
  /// **'It is not on this phone.'**
  String get chatCardUnavailable;

  /// No description provided for @chatPhotoOf.
  ///
  /// In en, this message translates to:
  /// **'{index} of {total}'**
  String chatPhotoOf(int index, int total);

  /// No description provided for @locationTitle.
  ///
  /// In en, this message translates to:
  /// **'Location'**
  String get locationTitle;

  /// No description provided for @locationRowHint.
  ///
  /// In en, this message translates to:
  /// **'What the company saves and when'**
  String get locationRowHint;

  /// No description provided for @locationNoticeTitle.
  ///
  /// In en, this message translates to:
  /// **'Your company saves where you worked'**
  String get locationNoticeTitle;

  /// No description provided for @locationNoticeIntro.
  ///
  /// In en, this message translates to:
  /// **'The app keeps your location only at the moments it gets it anyway:'**
  String get locationNoticeIntro;

  /// No description provided for @locationMomentVisit.
  ///
  /// In en, this message translates to:
  /// **'starting and finishing a visit'**
  String get locationMomentVisit;

  /// No description provided for @locationMomentPhoto.
  ///
  /// In en, this message translates to:
  /// **'taking a photo with the camera'**
  String get locationMomentPhoto;

  /// No description provided for @locationMomentMap.
  ///
  /// In en, this message translates to:
  /// **'opening the day map'**
  String get locationMomentMap;

  /// No description provided for @locationNoticeBackground.
  ///
  /// In en, this message translates to:
  /// **'In the background and when the app is closed, your location is not used. Your supervisor and the project office see the points.'**
  String get locationNoticeBackground;

  /// No description provided for @locationNoticeOk.
  ///
  /// In en, this message translates to:
  /// **'Got it'**
  String get locationNoticeOk;

  /// No description provided for @locationNoticeSettingsHint.
  ///
  /// In en, this message translates to:
  /// **'You can always find this in Settings → Location'**
  String get locationNoticeSettingsHint;

  /// No description provided for @locationLogOn.
  ///
  /// In en, this message translates to:
  /// **'Location log is on'**
  String get locationLogOn;

  /// No description provided for @locationExplanation.
  ///
  /// In en, this message translates to:
  /// **'The company saves your location when you start and finish a visit, take a photo or open the day map. In the background and when the app is closed, your location is not used.'**
  String get locationExplanation;

  /// No description provided for @locationWhoSees.
  ///
  /// In en, this message translates to:
  /// **'Your supervisor and the project office see the points. The company keeps them for a limited time.'**
  String get locationWhoSees;

  /// No description provided for @locationAccess.
  ///
  /// In en, this message translates to:
  /// **'Location access'**
  String get locationAccess;

  /// No description provided for @locationAccessGranted.
  ///
  /// In en, this message translates to:
  /// **'While using the app'**
  String get locationAccessGranted;

  /// No description provided for @locationAccessNotGranted.
  ///
  /// In en, this message translates to:
  /// **'Not allowed yet'**
  String get locationAccessNotGranted;

  /// No description provided for @locationAccessRefused.
  ///
  /// In en, this message translates to:
  /// **'Not allowed'**
  String get locationAccessRefused;

  /// No description provided for @locationUnsent.
  ///
  /// In en, this message translates to:
  /// **'Waiting to be sent'**
  String get locationUnsent;

  /// No description provided for @locationPoints.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 point} other{{count} points}}'**
  String locationPoints(int count);

  /// No description provided for @locationOpenSettings.
  ///
  /// In en, this message translates to:
  /// **'Open phone settings'**
  String get locationOpenSettings;

  /// No description provided for @locationFootnote.
  ///
  /// In en, this message translates to:
  /// **'Without location access, visits go on as usual, just without coordinates. Only the project office can turn the log on or off.'**
  String get locationFootnote;

  /// No description provided for @tabOrders.
  ///
  /// In en, this message translates to:
  /// **'Orders'**
  String get tabOrders;

  /// No description provided for @ordersDrafts.
  ///
  /// In en, this message translates to:
  /// **'Drafts · {count}'**
  String ordersDrafts(int count);

  /// No description provided for @ordersEmpty.
  ///
  /// In en, this message translates to:
  /// **'No drafts created'**
  String get ordersEmpty;

  /// No description provided for @orderStatusDraft.
  ///
  /// In en, this message translates to:
  /// **'Draft'**
  String get orderStatusDraft;

  /// No description provided for @orderCreate.
  ///
  /// In en, this message translates to:
  /// **'Create order'**
  String get orderCreate;

  /// No description provided for @orderDraftEntry.
  ///
  /// In en, this message translates to:
  /// **'Order draft'**
  String get orderDraftEntry;

  /// No description provided for @orderEntrySummary.
  ///
  /// In en, this message translates to:
  /// **'{lines, plural, =0{No items} =1{1 item} other{{lines} items}} · {total}'**
  String orderEntrySummary(int lines, String total);

  /// No description provided for @orderMoney.
  ///
  /// In en, this message translates to:
  /// **'{amount} {currency}'**
  String orderMoney(String amount, String currency);

  /// No description provided for @orderVisitCard.
  ///
  /// In en, this message translates to:
  /// **'Order'**
  String get orderVisitCard;

  /// No description provided for @orderAccepted.
  ///
  /// In en, this message translates to:
  /// **'No. {number} · {total}'**
  String orderAccepted(int number, String total);

  /// No description provided for @orderDetailsTitle.
  ///
  /// In en, this message translates to:
  /// **'Order details'**
  String get orderDetailsTitle;

  /// No description provided for @orderContract.
  ///
  /// In en, this message translates to:
  /// **'Contract'**
  String get orderContract;

  /// No description provided for @orderCounterparty.
  ///
  /// In en, this message translates to:
  /// **'Counterparty'**
  String get orderCounterparty;

  /// No description provided for @orderNotChosen.
  ///
  /// In en, this message translates to:
  /// **'Not chosen'**
  String get orderNotChosen;

  /// No description provided for @orderDeliveryDate.
  ///
  /// In en, this message translates to:
  /// **'Delivery date'**
  String get orderDeliveryDate;

  /// No description provided for @orderWarehouse.
  ///
  /// In en, this message translates to:
  /// **'Warehouse'**
  String get orderWarehouse;

  /// No description provided for @orderPriceList.
  ///
  /// In en, this message translates to:
  /// **'Price type'**
  String get orderPriceList;

  /// No description provided for @orderFromContract.
  ///
  /// In en, this message translates to:
  /// **'from contract'**
  String get orderFromContract;

  /// No description provided for @orderDeliveryMethod.
  ///
  /// In en, this message translates to:
  /// **'Delivery method'**
  String get orderDeliveryMethod;

  /// No description provided for @orderShipment.
  ///
  /// In en, this message translates to:
  /// **'Shipment'**
  String get orderShipment;

  /// No description provided for @orderPickup.
  ///
  /// In en, this message translates to:
  /// **'Pickup'**
  String get orderPickup;

  /// No description provided for @orderAddress.
  ///
  /// In en, this message translates to:
  /// **'Delivery address'**
  String get orderAddress;

  /// No description provided for @orderDiscount.
  ///
  /// In en, this message translates to:
  /// **'Order discount, %'**
  String get orderDiscount;

  /// No description provided for @orderPromo.
  ///
  /// In en, this message translates to:
  /// **'Promotion'**
  String get orderPromo;

  /// No description provided for @orderNoPromo.
  ///
  /// In en, this message translates to:
  /// **'None'**
  String get orderNoPromo;

  /// No description provided for @orderPromoParticipation.
  ///
  /// In en, this message translates to:
  /// **'Participates in a promotion'**
  String get orderPromoParticipation;

  /// No description provided for @orderComment.
  ///
  /// In en, this message translates to:
  /// **'Comment'**
  String get orderComment;

  /// No description provided for @orderToProducts.
  ///
  /// In en, this message translates to:
  /// **'To products'**
  String get orderToProducts;

  /// No description provided for @orderCatalogUnavailable.
  ///
  /// In en, this message translates to:
  /// **'Order data is not available right now'**
  String get orderCatalogUnavailable;

  /// No description provided for @orderOutletUnavailable.
  ///
  /// In en, this message translates to:
  /// **'Store data is not available right now'**
  String get orderOutletUnavailable;

  /// No description provided for @orderNoContracts.
  ///
  /// In en, this message translates to:
  /// **'This store has no contracts. An order can\'t be created.'**
  String get orderNoContracts;

  /// No description provided for @orderContractGone.
  ///
  /// In en, this message translates to:
  /// **'The selected contract is no longer available. Select another contract.'**
  String get orderContractGone;

  /// No description provided for @orderDetailsIncomplete.
  ///
  /// In en, this message translates to:
  /// **'Order details are not filled in'**
  String get orderDetailsIncomplete;

  /// No description provided for @orderSaveFailed.
  ///
  /// In en, this message translates to:
  /// **'Failed to save changes'**
  String get orderSaveFailed;

  /// No description provided for @orderDateNotFuture.
  ///
  /// In en, this message translates to:
  /// **'Delivery date must be in the future'**
  String get orderDateNotFuture;

  /// Under a stored delivery date that became a closed day of the outlet (spec §7.4).
  ///
  /// In en, this message translates to:
  /// **'The outlet is closed on this day'**
  String get orderDateClosed;

  /// Title of a draft whose outlet is no longer in the user's list.
  ///
  /// In en, this message translates to:
  /// **'Outlet is no longer on this phone'**
  String get orderOutletGone;

  /// No description provided for @orderDiscountInvalid.
  ///
  /// In en, this message translates to:
  /// **'Enter a discount from 0 to 99 in steps of 0.5%'**
  String get orderDiscountInvalid;

  /// No description provided for @orderDraftDetails.
  ///
  /// In en, this message translates to:
  /// **'Details'**
  String get orderDraftDetails;

  /// No description provided for @orderDraftDelivery.
  ///
  /// In en, this message translates to:
  /// **'Delivery {date}'**
  String orderDraftDelivery(String date);

  /// A discount on a line or the order: «10%», «7.5%» (spec §11.3).
  ///
  /// In en, this message translates to:
  /// **'−{percent}%'**
  String orderLineDiscount(String percent);

  /// No description provided for @orderGroupAdded.
  ///
  /// In en, this message translates to:
  /// **'Added products'**
  String get orderGroupAdded;

  /// No description provided for @orderGroupPartial.
  ///
  /// In en, this message translates to:
  /// **'Partly available'**
  String get orderGroupPartial;

  /// No description provided for @orderGroupOut.
  ///
  /// In en, this message translates to:
  /// **'Out of stock'**
  String get orderGroupOut;

  /// No description provided for @orderGroupTitle.
  ///
  /// In en, this message translates to:
  /// **'{title} · {count}'**
  String orderGroupTitle(String title, int count);

  /// No description provided for @orderLineStockOk.
  ///
  /// In en, this message translates to:
  /// **'{quantity} of {stock} in stock'**
  String orderLineStockOk(int quantity, int stock);

  /// No description provided for @orderLineStockPartial.
  ///
  /// In en, this message translates to:
  /// **'{quantity}, only {stock} in stock'**
  String orderLineStockPartial(int quantity, int stock);

  /// No description provided for @orderLineStockOut.
  ///
  /// In en, this message translates to:
  /// **'{quantity}, 0 in stock'**
  String orderLineStockOut(int quantity);

  /// No description provided for @orderLineVat.
  ///
  /// In en, this message translates to:
  /// **'VAT {amount}'**
  String orderLineVat(String amount);

  /// No description provided for @orderUnavailable.
  ///
  /// In en, this message translates to:
  /// **'Unavailable'**
  String get orderUnavailable;

  /// Name of a draft line whose product is gone from the catalog (spec R-DATA-7).
  ///
  /// In en, this message translates to:
  /// **'Product is no longer in the catalog'**
  String get orderProductGone;

  /// No description provided for @orderTotalsItems.
  ///
  /// In en, this message translates to:
  /// **'Items'**
  String get orderTotalsItems;

  /// No description provided for @orderTotalsPieces.
  ///
  /// In en, this message translates to:
  /// **'Pieces'**
  String get orderTotalsPieces;

  /// No description provided for @orderTotalsVat.
  ///
  /// In en, this message translates to:
  /// **'VAT'**
  String get orderTotalsVat;

  /// No description provided for @orderTotalsSum.
  ///
  /// In en, this message translates to:
  /// **'Total'**
  String get orderTotalsSum;

  /// No description provided for @orderDraftEmpty.
  ///
  /// In en, this message translates to:
  /// **'No products in the draft.'**
  String get orderDraftEmpty;

  /// No description provided for @orderDraftEmptyHint.
  ///
  /// In en, this message translates to:
  /// **'Tap “Products” to add them.'**
  String get orderDraftEmptyHint;

  /// No description provided for @orderDraftHint.
  ///
  /// In en, this message translates to:
  /// **'Totals on the phone are a preview: the server sets the final prices when it accepts the order. Tap a line to change the quantity; 0 removes it.'**
  String get orderDraftHint;

  /// No description provided for @orderAddProducts.
  ///
  /// In en, this message translates to:
  /// **'Products'**
  String get orderAddProducts;

  /// No description provided for @orderSend.
  ///
  /// In en, this message translates to:
  /// **'Send'**
  String get orderSend;

  /// No description provided for @orderLineRemoved.
  ///
  /// In en, this message translates to:
  /// **'Product removed from the order'**
  String get orderLineRemoved;

  /// No description provided for @orderPricesUpdatedTitle.
  ///
  /// In en, this message translates to:
  /// **'Attention'**
  String get orderPricesUpdatedTitle;

  /// No description provided for @orderPricesUpdated.
  ///
  /// In en, this message translates to:
  /// **'Product prices have been updated. Please check the data in your order drafts.'**
  String get orderPricesUpdated;

  /// No description provided for @orderCatalogTitle.
  ///
  /// In en, this message translates to:
  /// **'Products'**
  String get orderCatalogTitle;

  /// No description provided for @orderSearch.
  ///
  /// In en, this message translates to:
  /// **'Name or code'**
  String get orderSearch;

  /// No description provided for @orderGroups.
  ///
  /// In en, this message translates to:
  /// **'Groups'**
  String get orderGroups;

  /// No description provided for @orderGroupsCount.
  ///
  /// In en, this message translates to:
  /// **'Groups · {count}'**
  String orderGroupsCount(int count);

  /// No description provided for @orderHideOutOfStock.
  ///
  /// In en, this message translates to:
  /// **'Hide out of stock'**
  String get orderHideOutOfStock;

  /// No description provided for @orderResetFilters.
  ///
  /// In en, this message translates to:
  /// **'Reset'**
  String get orderResetFilters;

  /// No description provided for @orderProducts.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 product} other{{count} products}}'**
  String orderProducts(int count);

  /// No description provided for @orderSelectAll.
  ///
  /// In en, this message translates to:
  /// **'Select all'**
  String get orderSelectAll;

  /// No description provided for @orderNoItems.
  ///
  /// In en, this message translates to:
  /// **'No items to display'**
  String get orderNoItems;

  /// No description provided for @orderNoPrice.
  ///
  /// In en, this message translates to:
  /// **'no price'**
  String get orderNoPrice;

  /// No description provided for @orderInStock.
  ///
  /// In en, this message translates to:
  /// **'In stock {count}'**
  String orderInStock(int count);

  /// No description provided for @orderInOrder.
  ///
  /// In en, this message translates to:
  /// **'In order {quantity} pcs · {sum}'**
  String orderInOrder(int quantity, String sum);

  /// No description provided for @orderCatalogTotals.
  ///
  /// In en, this message translates to:
  /// **'In order: {lines, plural, =0{no items} =1{1 item} other{{lines} items}} · {quantity} pcs'**
  String orderCatalogTotals(int lines, int quantity);

  /// No description provided for @orderSetQuantity.
  ///
  /// In en, this message translates to:
  /// **'Set quantity · {count}'**
  String orderSetQuantity(int count);

  /// No description provided for @orderSelect.
  ///
  /// In en, this message translates to:
  /// **'Select: {name}'**
  String orderSelect(String name);

  /// No description provided for @orderUnselect.
  ///
  /// In en, this message translates to:
  /// **'Unselect: {name}'**
  String orderUnselect(String name);

  /// No description provided for @orderProductOutOfStock.
  ///
  /// In en, this message translates to:
  /// **'Product out of stock'**
  String get orderProductOutOfStock;

  /// No description provided for @orderPriceTypeUnresolved.
  ///
  /// In en, this message translates to:
  /// **'Could not determine the price type for the selected products. Please add the needed products one at a time.'**
  String get orderPriceTypeUnresolved;

  /// No description provided for @orderGroupsTitle.
  ///
  /// In en, this message translates to:
  /// **'Product groups'**
  String get orderGroupsTitle;

  /// No description provided for @orderGroupsLegend.
  ///
  /// In en, this message translates to:
  /// **'✓ whole group · — part'**
  String get orderGroupsLegend;

  /// No description provided for @orderGroupsShow.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{Show · 1 product} other{Show · {count} products}}'**
  String orderGroupsShow(int count);

  /// No description provided for @orderPickInStock.
  ///
  /// In en, this message translates to:
  /// **'in stock {stock}'**
  String orderPickInStock(int stock);

  /// No description provided for @orderPickInOrder.
  ///
  /// In en, this message translates to:
  /// **'in order {quantity} · in stock {stock}'**
  String orderPickInOrder(int quantity, int stock);

  /// No description provided for @orderQuantity.
  ///
  /// In en, this message translates to:
  /// **'Quantity, pcs'**
  String get orderQuantity;

  /// No description provided for @orderQuantityHint.
  ///
  /// In en, this message translates to:
  /// **'At most {max}. 0 removes them from the order.'**
  String orderQuantityHint(int max);

  /// No description provided for @orderQuantityMax.
  ///
  /// In en, this message translates to:
  /// **'Value must be at most {max}'**
  String orderQuantityMax(int max);

  /// No description provided for @orderLineDiscountLabel.
  ///
  /// In en, this message translates to:
  /// **'Product discount'**
  String get orderLineDiscountLabel;

  /// No description provided for @orderKeepAsIs.
  ///
  /// In en, this message translates to:
  /// **'Keep as is'**
  String get orderKeepAsIs;

  /// No description provided for @orderPreview.
  ///
  /// In en, this message translates to:
  /// **'Selected total, after discounts'**
  String get orderPreview;

  /// No description provided for @orderByContract.
  ///
  /// In en, this message translates to:
  /// **'by contract'**
  String get orderByContract;

  /// No description provided for @orderBackToDraft.
  ///
  /// In en, this message translates to:
  /// **'Back to draft'**
  String get orderBackToDraft;

  /// No description provided for @orderDiscountOff.
  ///
  /// In en, this message translates to:
  /// **'{percent}% off'**
  String orderDiscountOff(String percent);

  /// No description provided for @orderTotalsVatRate.
  ///
  /// In en, this message translates to:
  /// **'VAT {rate}%'**
  String orderTotalsVatRate(String rate);

  /// No description provided for @orderQuantityStockHint.
  ///
  /// In en, this message translates to:
  /// **'At most {max}: the stock of {name}. 0 removes them from the order.'**
  String orderQuantityStockHint(int max, String name);

  /// No description provided for @countOrders.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 order} other{{count} orders}}'**
  String countOrders(int count);

  /// No description provided for @signOutDrafts.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{You have 1 order draft. If another person signs in on this phone, it will be deleted.} other{You have {count} order drafts. If another person signs in on this phone, they will be deleted.}}'**
  String signOutDrafts(int count);

  /// No description provided for @ordersSent.
  ///
  /// In en, this message translates to:
  /// **'Sent'**
  String get ordersSent;

  /// No description provided for @ordersMore.
  ///
  /// In en, this message translates to:
  /// **'More: delete all drafts'**
  String get ordersMore;

  /// No description provided for @ordersDeleteAll.
  ///
  /// In en, this message translates to:
  /// **'Delete all drafts'**
  String get ordersDeleteAll;

  /// No description provided for @ordersDeleteAllConfirm.
  ///
  /// In en, this message translates to:
  /// **'Do you really want to delete all order drafts?'**
  String get ordersDeleteAllConfirm;

  /// No description provided for @ordersHint.
  ///
  /// In en, this message translates to:
  /// **'One draft per outlet, saved as you go. Start a new order from an outlet card or from a visit.'**
  String get ordersHint;

  /// No description provided for @ordersSentEmpty.
  ///
  /// In en, this message translates to:
  /// **'No orders created'**
  String get ordersSentEmpty;

  /// No description provided for @ordersSentHint.
  ///
  /// In en, this message translates to:
  /// **'Orders sent in the last 90 days. They are stored on the phone and open offline; a sent order cannot be changed or cancelled.'**
  String get ordersSentHint;

  /// No description provided for @orderDraftActions.
  ///
  /// In en, this message translates to:
  /// **'Draft actions'**
  String get orderDraftActions;

  /// No description provided for @orderOpen.
  ///
  /// In en, this message translates to:
  /// **'Open'**
  String get orderOpen;

  /// No description provided for @orderDelete.
  ///
  /// In en, this message translates to:
  /// **'Delete'**
  String get orderDelete;

  /// No description provided for @orderDeleteDraft.
  ///
  /// In en, this message translates to:
  /// **'Delete draft'**
  String get orderDeleteDraft;

  /// No description provided for @orderDeleteConfirm.
  ///
  /// In en, this message translates to:
  /// **'Do you really want to delete the order draft?'**
  String get orderDeleteConfirm;

  /// No description provided for @orderDeleted.
  ///
  /// In en, this message translates to:
  /// **'Order draft deleted'**
  String get orderDeleted;

  /// No description provided for @orderStatusQueued.
  ///
  /// In en, this message translates to:
  /// **'Queued'**
  String get orderStatusQueued;

  /// No description provided for @orderStatusRejected.
  ///
  /// In en, this message translates to:
  /// **'Rejected'**
  String get orderStatusRejected;

  /// No description provided for @orderQueuedNote.
  ///
  /// In en, this message translates to:
  /// **'Sends by itself when online'**
  String get orderQueuedNote;

  /// No description provided for @orderQueuedText.
  ///
  /// In en, this message translates to:
  /// **'The order sends by itself when the phone is online. While queued it cannot be changed; to edit it, tap “Back to draft”.'**
  String get orderQueuedText;

  /// No description provided for @orderUnqueue.
  ///
  /// In en, this message translates to:
  /// **'Back to draft'**
  String get orderUnqueue;

  /// No description provided for @orderSending.
  ///
  /// In en, this message translates to:
  /// **'Sending…'**
  String get orderSending;

  /// No description provided for @orderQueuedSaved.
  ///
  /// In en, this message translates to:
  /// **'The order is saved and will be sent automatically'**
  String get orderQueuedSaved;

  /// No description provided for @orderSentNumber.
  ///
  /// In en, this message translates to:
  /// **'Order sent (No. {number})'**
  String orderSentNumber(int number);

  /// No description provided for @orderMaybeReceived.
  ///
  /// In en, this message translates to:
  /// **'This order may already have been received. Changes made now may be ignored.'**
  String get orderMaybeReceived;

  /// No description provided for @orderRejectedTitle.
  ///
  /// In en, this message translates to:
  /// **'The server rejected the order'**
  String get orderRejectedTitle;

  /// No description provided for @orderSendAgain.
  ///
  /// In en, this message translates to:
  /// **'Send again'**
  String get orderSendAgain;

  /// No description provided for @orderRefusedDateClosed.
  ///
  /// In en, this message translates to:
  /// **'Delivery date {date} is a closed day for the outlet. Pick another date in the details and send again.'**
  String orderRefusedDateClosed(String date);

  /// No description provided for @orderRefusedNoPrice.
  ///
  /// In en, this message translates to:
  /// **'Some products have no price on the server. Remove them or change their price type and send again.'**
  String get orderRefusedNoPrice;

  /// No description provided for @orderRefusedValidation.
  ///
  /// In en, this message translates to:
  /// **'The server rejected the order. Check the order data and try again.'**
  String get orderRefusedValidation;

  /// No description provided for @orderRefusedOther.
  ///
  /// In en, this message translates to:
  /// **'Failed to send the order. Please try again.'**
  String get orderRefusedOther;

  /// No description provided for @orderLineNoPrice.
  ///
  /// In en, this message translates to:
  /// **'No price on the server'**
  String get orderLineNoPrice;

  /// No description provided for @orderLineRefused.
  ///
  /// In en, this message translates to:
  /// **'Rejected by the server: check the line'**
  String get orderLineRefused;

  /// No description provided for @orderFieldCause.
  ///
  /// In en, this message translates to:
  /// **'{field}: {reason}'**
  String orderFieldCause(String field, String reason);

  /// No description provided for @orderFieldRefused.
  ///
  /// In en, this message translates to:
  /// **'check the value'**
  String get orderFieldRefused;

  /// No description provided for @orderSentToday.
  ///
  /// In en, this message translates to:
  /// **'Today, {date}'**
  String orderSentToday(String date);

  /// No description provided for @orderSentYesterday.
  ///
  /// In en, this message translates to:
  /// **'Yesterday, {date}'**
  String orderSentYesterday(String date);

  /// No description provided for @orderSentMeta.
  ///
  /// In en, this message translates to:
  /// **'Delivery {date} · {lines, plural, =1{1 item} other{{lines} items}}'**
  String orderSentMeta(String date, int lines);

  /// No description provided for @orderNumber.
  ///
  /// In en, this message translates to:
  /// **'No. {number}'**
  String orderNumber(int number);

  /// No description provided for @orderTitle.
  ///
  /// In en, this message translates to:
  /// **'Order No. {number}'**
  String orderTitle(int number);

  /// No description provided for @orderCreatedAt.
  ///
  /// In en, this message translates to:
  /// **'Created {date} at {time}'**
  String orderCreatedAt(String date, String time);

  /// No description provided for @orderOutlet.
  ///
  /// In en, this message translates to:
  /// **'Outlet'**
  String get orderOutlet;

  /// No description provided for @orderResponsible.
  ///
  /// In en, this message translates to:
  /// **'Responsible'**
  String get orderResponsible;

  /// No description provided for @orderDelivery.
  ///
  /// In en, this message translates to:
  /// **'Delivery'**
  String get orderDelivery;

  /// No description provided for @orderDiscountShort.
  ///
  /// In en, this message translates to:
  /// **'Discount'**
  String get orderDiscountShort;

  /// No description provided for @orderSentLines.
  ///
  /// In en, this message translates to:
  /// **'Items · {count}'**
  String orderSentLines(int count);

  /// No description provided for @orderTotalsWeight.
  ///
  /// In en, this message translates to:
  /// **'Weight'**
  String get orderTotalsWeight;

  /// No description provided for @orderWeight.
  ///
  /// In en, this message translates to:
  /// **'{kg} kg'**
  String orderWeight(String kg);

  /// No description provided for @orderSentLine.
  ///
  /// In en, this message translates to:
  /// **'{quantity} × {price}'**
  String orderSentLine(int quantity, String price);

  /// No description provided for @orderSentHint.
  ///
  /// In en, this message translates to:
  /// **'Prices and totals were set by the server on acceptance; discounts are already in the price. A sent order cannot be changed or cancelled in the app.'**
  String get orderSentHint;

  /// No description provided for @orderPercent.
  ///
  /// In en, this message translates to:
  /// **'{percent}%'**
  String orderPercent(String percent);

  /// No description provided for @orderBackToSent.
  ///
  /// In en, this message translates to:
  /// **'Back to sent'**
  String get orderBackToSent;

  /// No description provided for @uploadOrder.
  ///
  /// In en, this message translates to:
  /// **'Order · {outlet}'**
  String uploadOrder(String outlet);

  /// No description provided for @orderPdf.
  ///
  /// In en, this message translates to:
  /// **'PDF'**
  String get orderPdf;

  /// No description provided for @orderPdfOpen.
  ///
  /// In en, this message translates to:
  /// **'Order PDF'**
  String get orderPdfOpen;

  /// No description provided for @orderPdfShare.
  ///
  /// In en, this message translates to:
  /// **'Share'**
  String get orderPdfShare;

  /// No description provided for @orderPdfShareAll.
  ///
  /// In en, this message translates to:
  /// **'Share: print, email, messenger'**
  String get orderPdfShareAll;

  /// No description provided for @orderPdfPages.
  ///
  /// In en, this message translates to:
  /// **'{count, plural, =1{1 page} other{{count} pages}} · built on the phone'**
  String orderPdfPages(int count);

  /// No description provided for @orderPdfFailed.
  ///
  /// In en, this message translates to:
  /// **'Failed to generate the document'**
  String get orderPdfFailed;

  /// No description provided for @orderDetailsLoadFailed.
  ///
  /// In en, this message translates to:
  /// **'Failed to load order details. Check your network connection.'**
  String get orderDetailsLoadFailed;

  /// No description provided for @orderPdfDraftTitle.
  ///
  /// In en, this message translates to:
  /// **'Order (draft)'**
  String get orderPdfDraftTitle;

  /// No description provided for @orderPdfGenerated.
  ///
  /// In en, this message translates to:
  /// **'Generated {date} {time}'**
  String orderPdfGenerated(String date, String time);

  /// No description provided for @orderPdfCreated.
  ///
  /// In en, this message translates to:
  /// **'Created'**
  String get orderPdfCreated;

  /// No description provided for @orderPdfAddress.
  ///
  /// In en, this message translates to:
  /// **'Address'**
  String get orderPdfAddress;

  /// No description provided for @orderPdfOrderDiscount.
  ///
  /// In en, this message translates to:
  /// **'Order discount'**
  String get orderPdfOrderDiscount;

  /// No description provided for @orderPdfLineNo.
  ///
  /// In en, this message translates to:
  /// **'No.'**
  String get orderPdfLineNo;

  /// No description provided for @orderPdfProduct.
  ///
  /// In en, this message translates to:
  /// **'Product'**
  String get orderPdfProduct;

  /// No description provided for @orderPdfQuantity.
  ///
  /// In en, this message translates to:
  /// **'Pcs'**
  String get orderPdfQuantity;

  /// No description provided for @orderPdfListPrice.
  ///
  /// In en, this message translates to:
  /// **'List price'**
  String get orderPdfListPrice;

  /// No description provided for @orderPdfDiscountedPrice.
  ///
  /// In en, this message translates to:
  /// **'Discounted price'**
  String get orderPdfDiscountedPrice;

  /// No description provided for @orderPdfLineDiscount.
  ///
  /// In en, this message translates to:
  /// **'Disc.'**
  String get orderPdfLineDiscount;

  /// No description provided for @orderPdfSum.
  ///
  /// In en, this message translates to:
  /// **'Amount'**
  String get orderPdfSum;

  /// No description provided for @orderPdfWeight.
  ///
  /// In en, this message translates to:
  /// **'Kg'**
  String get orderPdfWeight;

  /// No description provided for @orderPdfDraftNote.
  ///
  /// In en, this message translates to:
  /// **'Amounts are a preview; the server sets final prices when it accepts the order. Currency: {currency}.'**
  String orderPdfDraftNote(String currency);

  /// No description provided for @orderPdfSentNote.
  ///
  /// In en, this message translates to:
  /// **'Prices were set by the server on acceptance; discounts are already in the price. Currency: {currency}.'**
  String orderPdfSentNote(String currency);

  /// No description provided for @orderPdfFile.
  ///
  /// In en, this message translates to:
  /// **'Order'**
  String get orderPdfFile;

  /// No description provided for @orderPdfOutletCode.
  ///
  /// In en, this message translates to:
  /// **'Outlet code'**
  String get orderPdfOutletCode;

  /// No description provided for @photoCaptureFailed.
  ///
  /// In en, this message translates to:
  /// **'The photo was not saved. Take it again.'**
  String get photoCaptureFailed;

  /// No description provided for @photoCaptureFlash.
  ///
  /// In en, this message translates to:
  /// **'Flash'**
  String get photoCaptureFlash;

  /// No description provided for @photoCaptureTakePhoto.
  ///
  /// In en, this message translates to:
  /// **'Take the photo'**
  String get photoCaptureTakePhoto;

  /// No description provided for @photoCaptureDone.
  ///
  /// In en, this message translates to:
  /// **'Done'**
  String get photoCaptureDone;

  /// No description provided for @photoCaptureDenied.
  ///
  /// In en, this message translates to:
  /// **'The app has no access to the camera. Allow it in the phone settings.'**
  String get photoCaptureDenied;

  /// No description provided for @photoCaptureSettings.
  ///
  /// In en, this message translates to:
  /// **'Settings'**
  String get photoCaptureSettings;

  /// No description provided for @photoCaptureOpenFailed.
  ///
  /// In en, this message translates to:
  /// **'The camera did not start.'**
  String get photoCaptureOpenFailed;

  /// No description provided for @photoCaptureRetry.
  ///
  /// In en, this message translates to:
  /// **'Try again'**
  String get photoCaptureRetry;

  /// No description provided for @photoCaptureDelete.
  ///
  /// In en, this message translates to:
  /// **'Delete the photo'**
  String get photoCaptureDelete;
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
