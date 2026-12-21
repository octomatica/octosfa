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
  String get reminderTitle => 'Notifications';

  @override
  String get reminderBody =>
      'The app tells you about new tasks and messages and reminds you in the evening if visits are still on the phone. It needs permission to show notifications.';

  @override
  String get reminderLater => 'No, thanks';

  @override
  String get reminderContinue => 'Continue';

  @override
  String get accountLanguage => 'Language';

  @override
  String get settingsTitle => 'Settings';

  @override
  String get settingsVersion => 'Version';

  @override
  String settingsVersionValue(String version, String build) {
    return '$version, build $build';
  }

  @override
  String get settingsTechInfo => 'Technical information';

  @override
  String get settingsTechInfoHint => 'For support';

  @override
  String get notificationsTitle => 'Notifications';

  @override
  String get notificationsOsOff => 'Notifications are off on this phone';

  @override
  String get notificationsOsOffHint =>
      'Allow them in the phone settings to get new tasks and messages.';

  @override
  String get notificationsOpenSettings => 'Open settings';

  @override
  String get notificationsTasks => 'Tasks';

  @override
  String get notificationsTasksHint => 'A new task from your supervisor';

  @override
  String get notificationsChatMessages => 'Chat messages';

  @override
  String get notificationsChatMessagesHint => 'Direct, group and team chats';

  @override
  String get notificationsAnnouncements => 'Announcements';

  @override
  String get notificationsAnnouncementsHint =>
      'Always on: the office reaches everyone';

  @override
  String get techInfoHint =>
      'If something does not work, send this to support. There are no passwords here.';

  @override
  String get techInfoShare => 'Share';

  @override
  String get techInfoCopy => 'Copy';

  @override
  String get techInfoCopied => 'Copied';

  @override
  String get techInfoSubject => 'OctoSFA: technical information';

  @override
  String get techApp => 'App';

  @override
  String get techEnvironment => 'Environment';

  @override
  String get techServer => 'Server';

  @override
  String get techDeviceId => 'Device ID';

  @override
  String get techDevice => 'Device';

  @override
  String get techOs => 'OS';

  @override
  String get techLanguage => 'App language';

  @override
  String get techPhoneLocale => 'Phone language';

  @override
  String get techTimeZone => 'Time zone';

  @override
  String get techPhoneTime => 'Phone time';

  @override
  String get techFreeSpace => 'Free space';

  @override
  String techFreeSpaceValue(String size) {
    return '$size GB';
  }

  @override
  String get techUnknown => 'unknown';

  @override
  String get techUser => 'User';

  @override
  String get techUserId => 'User ID';

  @override
  String get techProject => 'Project';

  @override
  String get techProjectId => 'Project ID';

  @override
  String get techLastSync => 'Last sync';

  @override
  String get techWaiting => 'Waiting to be sent';

  @override
  String get techRejected => 'Rejected';

  @override
  String get techNothing => 'nothing';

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

  @override
  String get answerBlockNotStarted => 'The block is not started';

  @override
  String get answerTakePhoto => 'Take a photo';

  @override
  String get answerRequired => 'Not answered';

  @override
  String answerPhotosTooFew(int count) {
    return 'Take at least $count photos';
  }

  @override
  String get answerPhotosTooMany => 'Too many photos: remove some';

  @override
  String answerChooseAtLeast(int count) {
    return 'Choose at least $count';
  }

  @override
  String answerChooseAtMost(int count) {
    return 'Choose at most $count';
  }

  @override
  String answerAtLeast(String min) {
    return 'Must be at least $min';
  }

  @override
  String answerOnOrAfter(String date) {
    return 'Must be on or after $date';
  }

  @override
  String get answerTooSmall => 'Too small';

  @override
  String answerAtMost(String max) {
    return 'Must be at most $max';
  }

  @override
  String answerOnOrBefore(String date) {
    return 'Must be on or before $date';
  }

  @override
  String get answerTooLarge => 'Too large';

  @override
  String answerTooLong(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'At most $count characters',
      one: 'At most 1 character',
    );
    return '$_temp0';
  }

  @override
  String get answerInvalidRange => 'The start is after the end';

  @override
  String answerPeriodTooLong(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'At most $count days',
      one: 'At most 1 day',
    );
    return '$_temp0';
  }

  @override
  String get answerWholeNumber => 'Enter a whole number';

  @override
  String get answerCheck => 'Check the answer';

  @override
  String get rejectInvalidAnswers =>
      'Some answers do not match the visit form.';

  @override
  String get rejectInvalidPhotos =>
      'The photos do not match the answers of the visit.';

  @override
  String get rejectOutletNotAssigned =>
      'The outlet is not assigned to you any more.';

  @override
  String get rejectUnknownOutlet => 'The outlet is no longer in the project.';

  @override
  String get rejectUnknownTemplate =>
      'The server does not know this visit form.';

  @override
  String get rejectVisitConflict =>
      'The server already has a different copy of this visit.';

  @override
  String get rejectCorrectionNotSupported =>
      'The visit cannot be changed after sending.';

  @override
  String get rejectEditWindowClosed =>
      'The time to correct this visit is over.';

  @override
  String get rejectInvalidCancellation =>
      'The cancelled visit could not be recorded.';

  @override
  String get rejectUnknownCancelReason =>
      'The server does not know this cancel reason.';

  @override
  String get rejectUnknownTask =>
      'A task of the visit is not yours or not for this outlet.';

  @override
  String get rejectInvalidTaskResults =>
      'The task results do not match the tasks.';

  @override
  String get rejectVisit => 'The server did not accept the visit.';

  @override
  String get rejectPhotoVisitRejected => 'Its visit was not accepted.';

  @override
  String get rejectPhotoTooLarge => 'The photo file is too large.';

  @override
  String get rejectPhotoFileMissing =>
      'The photo file is missing on this phone.';

  @override
  String get rejectPhotoUploadFailed => 'The upload kept failing.';

  @override
  String get rejectPhotoNotFound => 'The server does not expect this photo.';

  @override
  String get rejectPhotoConflict =>
      'The server already has a different photo with this id.';

  @override
  String get rejectPhoto => 'The server did not accept the photo.';

  @override
  String get reminderNotificationTitle => 'Visits not uploaded';

  @override
  String reminderNotificationBody(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Not uploaded: $count visits. Connect to the network.',
      one: 'Not uploaded: 1 visit. Connect to the network.',
    );
    return '$_temp0';
  }

  @override
  String get reminderChannel => 'Upload reminders';

  @override
  String get reminderChannelDescription =>
      'Visits not uploaded at the end of the day';

  @override
  String get pushChannelTasks => 'Tasks';

  @override
  String get pushChannelTasksDescription => 'New tasks from the supervisor';

  @override
  String get pushChannelMessages => 'Messages';

  @override
  String get pushChannelMessagesDescription => 'Messages in chats';

  @override
  String get pushChannelAnnouncements => 'Announcements';

  @override
  String get pushChannelAnnouncementsDescription =>
      'Messages from the office in «Announcements»';

  @override
  String get uploadTitle => 'Upload';

  @override
  String get uploadSyncing => 'Syncing…';

  @override
  String uploadLastSync(String when) {
    return 'Last sync: $when';
  }

  @override
  String uploadDeactivated(String when) {
    return 'Your account is deactivated. Connect to the network to send your visits by $when: after that they are deleted from this phone. Contact your supervisor.';
  }

  @override
  String get uploadNoAccess =>
      'You have no access to the project. Contact your supervisor.';

  @override
  String get uploadAppUnsupported =>
      'This version of the app is no longer supported. What you did is still sent; update the app to start new visits.';

  @override
  String get uploadConfigNewer =>
      'The project uses a newer visit form. Update the app; until then visits use the previous form.';

  @override
  String get uploadWaiting => 'Waiting to be sent';

  @override
  String get uploadAllSent => 'Everything is sent.';

  @override
  String get uploadPhotosAfterVisits => 'Sent after their visits';

  @override
  String get uploadSentWithNetwork =>
      'They are sent as soon as there is network.';

  @override
  String get uploadNotAccepted => 'Not accepted';

  @override
  String uploadRejectedVisit(String outlet, String when) {
    return '$outlet, $when';
  }

  @override
  String uploadRejectedPhoto(String when) {
    return 'Photo, $when';
  }

  @override
  String uploadRejectedKept(int days) {
    String _temp0 = intl.Intl.pluralLogic(
      days,
      locale: localeName,
      other: 'Contact your supervisor. They stay on this phone for $days days.',
      one: 'Contact your supervisor. They stay on this phone for 1 day.',
    );
    return '$_temp0';
  }

  @override
  String get uploadTestDeleteKey => 'Delete database key (test)';

  @override
  String get uploadTestKeyDeleted => 'Database key deleted';

  @override
  String get uploadTestKeyDeletedBody =>
      'Close the app completely and open it again. It will ask you to sign in to unlock the saved visits.';

  @override
  String get updateTitle => 'Update the app';

  @override
  String get updateBody =>
      'This version of the app is no longer supported. Everything you did is sent. Install the latest version to start new visits.';

  @override
  String updateVersions(String installed, String required) {
    return 'Installed $installed, required $required or later';
  }

  @override
  String get updateChecking => 'Checking…';

  @override
  String get updateCheckAgain => 'Check again';

  @override
  String get updateOpenStore => 'Update';

  @override
  String updateAvailable(String version) {
    return 'Update available · $version';
  }

  @override
  String get updateAvailableHint =>
      'Install the new version from TestFlight or App Distribution.';

  @override
  String get dismiss => 'Dismiss';

  @override
  String get blockOptional => 'Optional';

  @override
  String get blockNoRequired => 'No required questions';

  @override
  String blockProgress(int done, int total) {
    return '$done of $total required';
  }

  @override
  String blockHasGaps(String progress) {
    return '$progress · has gaps';
  }

  @override
  String get done => 'Done';

  @override
  String get fieldPrevious => 'Previous field';

  @override
  String get fieldNext => 'Next field';

  @override
  String choiceSelected(int count) {
    return '$count selected';
  }

  @override
  String get choiceChoose => 'Choose';

  @override
  String get search => 'Search';

  @override
  String get nothingFound => 'Nothing found';

  @override
  String choiceDone(int count) {
    return 'Done · $count selected';
  }

  @override
  String get dateLabel => 'Date';

  @override
  String get dateFrom => 'From';

  @override
  String get dateTo => 'To';

  @override
  String dateNotSet(String label) {
    return '$label: not set';
  }

  @override
  String dateSet(String label, String date) {
    return '$label: $date';
  }

  @override
  String get clear => 'Clear';

  @override
  String get numberLess => 'Less';

  @override
  String get numberMore => 'More';

  @override
  String get photoUploaded => 'Uploaded';

  @override
  String photoLabel(String status) {
    return 'Photo, $status';
  }

  @override
  String get takePhoto => 'Take a photo';

  @override
  String get cameraDenied =>
      'The app has no access to the camera. Allow it in the phone settings.';

  @override
  String get cameraUnavailable => 'The camera is not available.';

  @override
  String get cameraClose => 'Close the camera';

  @override
  String get cameraRetake => 'Retake';

  @override
  String get cameraShutter => 'Take the photo';

  @override
  String cameraSaved(int count) {
    return '$count saved';
  }

  @override
  String cameraSavedOf(int count, int limit) {
    return '$count of $limit saved';
  }

  @override
  String get tasksTitle => 'Tasks';

  @override
  String taskDue(String date) {
    return 'Due $date';
  }

  @override
  String get taskPhotoRequired => 'Photo required';

  @override
  String get taskCancelled => 'Cancelled';

  @override
  String get taskExample => 'Example';

  @override
  String get taskExampleMissing =>
      'The example photo has not reached the phone yet. Sync to get it.';

  @override
  String get taskDone => 'Done';

  @override
  String get taskNotDone => 'Not done';

  @override
  String get taskComment => 'Comment';

  @override
  String get taskExamplePhoto => 'Example photo';

  @override
  String get blockNotApplicable => 'This block does not apply to this visit.';

  @override
  String get blockBack => 'Back to the visit';

  @override
  String get blockNext => 'Next block';

  @override
  String get questionRequired => 'Required';

  @override
  String photoLimitMin(int min) {
    return 'At least $min';
  }

  @override
  String photoLimitMax(int max) {
    return 'Up to $max';
  }

  @override
  String photoLimitMinMax(int min, int max) {
    return 'At least $min, up to $max';
  }

  @override
  String get galleryFailed => 'The gallery could not be opened.';

  @override
  String get photoSourceCamera => 'Camera';

  @override
  String get photoSourceGallery => 'Gallery';

  @override
  String get photoTitle => 'Photo';

  @override
  String get photoGone => 'The photo is uploaded and no longer on the phone.';

  @override
  String get photoDelete => 'Delete photo';

  @override
  String get visitEditWindowOver => 'The time to correct this visit is over.';

  @override
  String get visitPhotoFailed => 'The photo could not be saved. Take it again.';

  @override
  String get visitTaskPhotoNeeded =>
      'This task needs a photo. Take one, then mark it done.';

  @override
  String get visitFinishFailed => 'The visit could not be finished. Try again.';

  @override
  String get visitCancelFailed =>
      'The visit could not be cancelled. Try again.';

  @override
  String get visitTitle => 'Visit';

  @override
  String get visitMissing =>
      'This visit cannot be opened: its form is not on the phone. Sync and try again.';

  @override
  String get visitCancel => 'Cancel visit';

  @override
  String get visitCorrecting =>
      'Correcting the visit. Finish it again to send the correction.';

  @override
  String get visitNoLocation => 'Started without location';

  @override
  String get visitEdit => 'Edit visit';

  @override
  String get visitFinishing => 'Finishing…';

  @override
  String get visitCancelling => 'Cancelling…';

  @override
  String get visitFinish => 'Finish visit';

  @override
  String get visitFinishTitle => 'Finish the visit?';

  @override
  String get visitFinishCorrection =>
      'The correction will be sent as soon as there is network.';

  @override
  String get visitFinishSend => 'It will be sent as soon as there is network.';

  @override
  String get visitNotYet => 'Not yet';

  @override
  String get visitGapsTitle => 'Fill these in to finish the visit';

  @override
  String visitGap(String block, String question) {
    return '$block → $question';
  }

  @override
  String visitProductGaps(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count products have gaps',
      one: '1 product has gaps',
    );
    return '$_temp0';
  }

  @override
  String visitElapsed(String duration) {
    return 'In the visit for $duration';
  }

  @override
  String get durationUnderMinute => 'less than a minute';

  @override
  String durationMinutes(int minutes) {
    return '$minutes min';
  }

  @override
  String visitCancelledAt(String time, String reason) {
    return 'Cancelled at $time: $reason';
  }

  @override
  String visitFinishedAt(String time) {
    return 'Finished at $time';
  }

  @override
  String visitTook(String duration) {
    return 'Took $duration';
  }

  @override
  String visitCorrectedAt(String time) {
    return 'Corrected at $time';
  }

  @override
  String visitRejected(String reason) {
    return 'Not accepted: $reason';
  }

  @override
  String get visitCancelledReadOnly => 'A cancelled visit cannot be changed.';

  @override
  String get visitReadOnly => 'This visit can no longer be changed.';

  @override
  String visitEditUntil(String when) {
    return 'You can correct it until $when.';
  }

  @override
  String get cancelTitle => 'Cancel the visit?';

  @override
  String get cancelBody =>
      'Its answers and photos are deleted from the phone. The cancellation with its reason is sent to the server.';

  @override
  String get cancelNoReasons =>
      'The cancel reasons have not reached the phone yet. Connect to the network and sync.';

  @override
  String get cancelWhy => 'Why?';

  @override
  String get cancelComment => 'Comment (optional)';

  @override
  String get cancelKeep => 'Keep the visit';

  @override
  String get skuNoProducts => 'There are no products to check at this outlet.';

  @override
  String get skuMarkRest => 'Mark the rest: on shelf';

  @override
  String get skuNoMatch => 'No products match the filters.';

  @override
  String get skuOtherCategory => 'Other';

  @override
  String get skuAllAnswered => 'Every product in the list is answered.';

  @override
  String skuMarkTitle(String products) {
    return 'Mark $products as on the shelf?';
  }

  @override
  String skuMarkBody(String question, int seconds) {
    return '«$question» becomes «Yes» for every product of this list without an answer. You can undo it for $seconds seconds.';
  }

  @override
  String get skuMark => 'Mark';

  @override
  String skuMarked(String products) {
    return 'Marked $products.';
  }

  @override
  String get undo => 'Undo';

  @override
  String countProducts(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count products',
      one: '1 product',
    );
    return '$_temp0';
  }

  @override
  String skuFilled(int done, int total) {
    return 'Filled $done of $total';
  }

  @override
  String get skuSearch => 'Name or code';

  @override
  String get skuFilterAll => 'All';

  @override
  String get skuFilterUnfilled => 'Not filled';

  @override
  String get skuFilterGaps => 'With gaps';

  @override
  String get skuBrand => 'Brand';

  @override
  String get skuCategory => 'Category';

  @override
  String skuChipValue(String name, String value) {
    return '$name: $value';
  }

  @override
  String get skuAny => 'Any';

  @override
  String get skuRowNotFilled => 'Not filled';

  @override
  String get skuRowFilled => 'Filled';

  @override
  String get skuRowGap => 'Has a gap';

  @override
  String lastPrice(String price) {
    return 'Last time: $price';
  }

  @override
  String get yes => 'Yes';

  @override
  String get no => 'No';

  @override
  String get teamPeople => 'People';

  @override
  String teamTasks(int count) {
    return 'Tasks ($count)';
  }

  @override
  String teamAsOf(String time) {
    return 'Data as of $time';
  }

  @override
  String get teamEmpty =>
      'No one in your team yet. The project admin sets who reports to you.';

  @override
  String get teamTasksEmpty => 'No tasks yet. Set one with «New task».';

  @override
  String get teamSupervisor => 'Supervisor';

  @override
  String teamPlannedDone(int done, int planned) {
    return '$done of $planned planned';
  }

  @override
  String teamUnplanned(int count) {
    return '$count outside the plan';
  }

  @override
  String teamOutsideGeofence(int count) {
    return '$count outside the geofence';
  }

  @override
  String get teamNoVisits => 'No visits today';

  @override
  String teamLastVisit(String outlet, String time) {
    return 'Last visit: $outlet, $time';
  }

  @override
  String get teamOutletUnknownLower => 'outlet not on the phone';

  @override
  String get teamNeverSynced => 'Has not synced yet';

  @override
  String teamNoSyncSince(String when) {
    return 'No sync since $when';
  }

  @override
  String get taskStateWaiting => 'Waiting for network';

  @override
  String get taskStateOpen => 'Open';

  @override
  String get taskStateExpired => 'Expired';

  @override
  String get taskStateRejected => 'Not accepted';

  @override
  String get taskOutletUnknown => 'Outlet not on the phone';

  @override
  String get taskNotInTeam => 'Not in your team';

  @override
  String get taskChangePending => 'change waiting for network';

  @override
  String get memberPlanToday => 'Plan for today';

  @override
  String get memberNewTaskHere => 'New task here';

  @override
  String get memberNoTasks => 'No tasks.';

  @override
  String memberOpenTasks(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count open tasks',
      one: '1 open task',
    );
    return '$_temp0';
  }

  @override
  String get setTaskCancelTitle => 'Cancel the task?';

  @override
  String get setTaskCancelBody =>
      'The task disappears from the phone of the person who does it after their next sync.';

  @override
  String get setTaskKeep => 'Keep it';

  @override
  String get setTaskCancel => 'Cancel task';

  @override
  String get setTaskTitle => 'Task';

  @override
  String get setTaskChangePending =>
      'The change is on the phone and goes with the next sync.';

  @override
  String get setTaskChange => 'Change text or due date';

  @override
  String get taskRejectAssignee =>
      'The person is no longer in the project. Set the task again to someone else.';

  @override
  String get taskRejectOutlet =>
      'The outlet is no longer active. Set the task again at another outlet.';

  @override
  String get taskRejectNotInTeam => 'The person is no longer in your team.';

  @override
  String get taskRejectConflict =>
      'A task with this id already exists. Set it again.';

  @override
  String get taskReject => 'The server did not accept the task.';

  @override
  String get taskMe => 'Me';

  @override
  String get taskFormNew => 'New task';

  @override
  String get taskFormChange => 'Change task';

  @override
  String get taskFormSaveFailed => 'Could not save the task. Try again.';

  @override
  String get taskFormSet => 'Set task';

  @override
  String get save => 'Save';

  @override
  String get taskFormWho => 'Who';

  @override
  String get taskFormChooseWho => 'Choose who does it';

  @override
  String get taskFormWhoError => 'Choose who does the task.';

  @override
  String get taskFormOutlet => 'Outlet';

  @override
  String get taskFormChooseOutlet => 'Choose the outlet';

  @override
  String get taskFormOutletError => 'Choose the outlet.';

  @override
  String get taskFormDue => 'Due';

  @override
  String get taskFormWhat => 'What to do';

  @override
  String get taskFormWhatError => 'Write what to do.';

  @override
  String get taskFormPhotoHint =>
      'The task can be marked done only with a photo.';

  @override
  String get taskFormExample => 'Example photo (optional)';

  @override
  String get remove => 'Remove';

  @override
  String get tabChats => 'Chats';

  @override
  String get chatsSearch => 'Search by name or chat';

  @override
  String get chatsNew => 'New chat';

  @override
  String get chatsEmpty => 'No chats yet. Start one with «New chat».';

  @override
  String get chatsNothingFound => 'No chats with this name.';

  @override
  String get chatsOffline => 'Chats load when the phone is online.';

  @override
  String get chatsDisabled => 'The messenger is turned off in this project.';

  @override
  String get chatsError => 'Could not load the chats. Pull down to try again.';

  @override
  String get chatAnnouncements => 'Announcements';

  @override
  String chatTeamOf(String name) {
    return 'Team · $name';
  }

  @override
  String get chatTeam => 'Team';

  @override
  String get chatGroup => 'Group';

  @override
  String get chatFormerMember => 'Former member';

  @override
  String get chatYou => 'You';

  @override
  String chatPreview(String author, String text) {
    return '$author: $text';
  }

  @override
  String get chatNoMessages => 'No messages yet';

  @override
  String get chatMessageDeleted => 'Message deleted';

  @override
  String get chatEntityOutlet => 'Outlet';

  @override
  String get chatEntityVisit => 'Visit';

  @override
  String get chatEntityTask => 'Task';

  @override
  String get chatToday => 'Today';

  @override
  String get chatYesterday => 'Yesterday';

  @override
  String get chatAnnouncementsSubtitle =>
      'Project channel · only the office writes';

  @override
  String get chatMessageHint => 'Message';

  @override
  String get chatSend => 'Send';

  @override
  String chatReplyTo(String name) {
    return 'Reply: $name';
  }

  @override
  String get chatCancelReply => 'Cancel reply';

  @override
  String get chatReply => 'Reply';

  @override
  String get chatCopy => 'Copy';

  @override
  String get chatDelete => 'Delete';

  @override
  String get chatCopied => 'Copied';

  @override
  String get chatDeleteFailed =>
      'Could not delete the message. Try again when the phone is online.';

  @override
  String get chatSending => 'Sending';

  @override
  String get chatNotSent => 'Not sent';

  @override
  String get chatRetry => 'Retry';

  @override
  String get chatDelivered => 'Delivered';

  @override
  String get chatRead => 'Read';

  @override
  String chatReadBy(int count, int total) {
    return 'Read by $count of $total';
  }

  @override
  String get chatOffline => 'No connection';

  @override
  String get chatOfflineBody =>
      'Messages go by themselves when the network is back, while the app is open. Visits are not held up.';

  @override
  String get chatOnlyOffice => 'Only the office can write in this channel';

  @override
  String get chatWriteOffice => 'Message the office';

  @override
  String get chatNoOffice => 'There is no one in the office to write to yet.';

  @override
  String get chatClosed =>
      'The conversation is closed: you are no longer in one team.';

  @override
  String get chatReadOnly => 'This chat is read-only.';

  @override
  String get chatNotFound => 'This chat is not available to you any more.';

  @override
  String get chatLoadOffline => 'The chat opens when the phone is online.';

  @override
  String get chatLoadError => 'Could not open the chat. Try again later.';

  @override
  String get chatContactsEmpty => 'No one to write to yet.';

  @override
  String get chatPickOffice => 'Whom to write to';

  @override
  String get chatRoleProjectAdmin => 'Project admin';

  @override
  String get chatRoleSupervisor => 'Supervisor';

  @override
  String get chatRoleFieldWorker => 'Field worker';

  @override
  String chatMembers(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count members',
      one: '$count member',
    );
    return '$_temp0';
  }

  @override
  String get chatAttach => 'Attach';

  @override
  String get chatAttachCamera => 'Camera';

  @override
  String get chatAttachGallery => 'Gallery';

  @override
  String get chatAttachFile => 'File: PDF, Excel, CSV';

  @override
  String chatAttachLimit(int count) {
    return 'Up to $count photos and files in one message.';
  }

  @override
  String get chatRemoveAttachment => 'Remove';

  @override
  String get chatPhotoTooLarge => 'The photo is larger than 2 MB.';

  @override
  String chatFileTooLarge(String name) {
    return '«$name» is larger than 20 MB.';
  }

  @override
  String chatFileWrongType(String name) {
    return '«$name»: only PDF, Excel and CSV files can be sent.';
  }

  @override
  String get chatPhotoUnreadable => 'Could not read the picture.';

  @override
  String get chatPhoto => 'Photo';

  @override
  String chatPhotos(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count photos',
      one: '$count photo',
    );
    return '$_temp0';
  }

  @override
  String get chatAttachment => 'Attachment';

  @override
  String get chatExpired => 'Deleted after the storage period';

  @override
  String chatSizeKb(String size) {
    return '$size KB';
  }

  @override
  String chatSizeMb(String size) {
    return '$size MB';
  }

  @override
  String get chatFileOpenFailed =>
      'Could not open the file. Try again when the phone is online.';

  @override
  String get chatPhotoFailed => 'The photo did not load. Tap to try again.';

  @override
  String get chatCardUnavailable => 'It is not on this phone.';

  @override
  String chatPhotoOf(int index, int total) {
    return '$index of $total';
  }

  @override
  String get locationTitle => 'Location';

  @override
  String get locationRowHint => 'What the company saves and when';

  @override
  String get locationNoticeTitle => 'Your company saves where you worked';

  @override
  String get locationNoticeIntro =>
      'The app keeps your location only at the moments it gets it anyway:';

  @override
  String get locationMomentVisit => 'starting and finishing a visit';

  @override
  String get locationMomentPhoto => 'taking a photo with the camera';

  @override
  String get locationMomentMap => 'opening the day map';

  @override
  String get locationNoticeBackground =>
      'In the background and when the app is closed, your location is not used. Your supervisor and the project office see the points.';

  @override
  String get locationNoticeOk => 'Got it';

  @override
  String get locationNoticeSettingsHint =>
      'You can always find this in Settings → Location';

  @override
  String get locationLogOn => 'Location log is on';

  @override
  String get locationExplanation =>
      'The company saves your location when you start and finish a visit, take a photo or open the day map. In the background and when the app is closed, your location is not used.';

  @override
  String get locationWhoSees =>
      'Your supervisor and the project office see the points. The company keeps them for a limited time.';

  @override
  String get locationAccess => 'Location access';

  @override
  String get locationAccessGranted => 'While using the app';

  @override
  String get locationAccessNotGranted => 'Not allowed yet';

  @override
  String get locationAccessRefused => 'Not allowed';

  @override
  String get locationUnsent => 'Waiting to be sent';

  @override
  String locationPoints(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count points',
      one: '1 point',
    );
    return '$_temp0';
  }

  @override
  String get locationOpenSettings => 'Open phone settings';

  @override
  String get locationFootnote =>
      'Without location access, visits go on as usual, just without coordinates. Only the project office can turn the log on or off.';

  @override
  String get tabOrders => 'Orders';

  @override
  String ordersDrafts(int count) {
    return 'Drafts · $count';
  }

  @override
  String get ordersEmpty => 'No drafts created';

  @override
  String get orderStatusDraft => 'Draft';

  @override
  String get orderCreate => 'Create order';

  @override
  String get orderDraftEntry => 'Order draft';

  @override
  String orderEntrySummary(int lines, String total) {
    String _temp0 = intl.Intl.pluralLogic(
      lines,
      locale: localeName,
      other: '$lines items',
      one: '1 item',
      zero: 'No items',
    );
    return '$_temp0 · $total';
  }

  @override
  String orderMoney(String amount, String currency) {
    return '$amount $currency';
  }

  @override
  String get orderVisitCard => 'Order';

  @override
  String orderAccepted(int number, String total) {
    return 'No. $number · $total';
  }

  @override
  String get orderDetailsTitle => 'Order details';

  @override
  String get orderContract => 'Contract';

  @override
  String get orderCounterparty => 'Counterparty';

  @override
  String get orderNotChosen => 'Not chosen';

  @override
  String get orderDeliveryDate => 'Delivery date';

  @override
  String get orderWarehouse => 'Warehouse';

  @override
  String get orderPriceList => 'Price type';

  @override
  String get orderFromContract => 'from contract';

  @override
  String get orderDeliveryMethod => 'Delivery method';

  @override
  String get orderShipment => 'Shipment';

  @override
  String get orderPickup => 'Pickup';

  @override
  String get orderAddress => 'Delivery address';

  @override
  String get orderDiscount => 'Order discount, %';

  @override
  String get orderPromo => 'Promotion';

  @override
  String get orderNoPromo => 'None';

  @override
  String get orderPromoParticipation => 'Participates in a promotion';

  @override
  String get orderComment => 'Comment';

  @override
  String get orderToProducts => 'To products';

  @override
  String get orderCatalogUnavailable => 'Order data is not available right now';

  @override
  String get orderOutletUnavailable => 'Store data is not available right now';

  @override
  String get orderNoContracts =>
      'This store has no contracts. An order can\'t be created.';

  @override
  String get orderContractGone =>
      'The selected contract is no longer available. Select another contract.';

  @override
  String get orderDetailsIncomplete => 'Order details are not filled in';

  @override
  String get orderSaveFailed => 'Failed to save changes';

  @override
  String get orderDateNotFuture => 'Delivery date must be in the future';

  @override
  String get orderDateClosed => 'The outlet is closed on this day';

  @override
  String get orderOutletGone => 'Outlet is no longer on this phone';

  @override
  String get orderDiscountInvalid =>
      'Enter a discount from 0 to 99 in steps of 0.5%';

  @override
  String get orderDraftDetails => 'Details';

  @override
  String orderDraftDelivery(String date) {
    return 'Delivery $date';
  }

  @override
  String orderLineDiscount(String percent) {
    return '−$percent%';
  }

  @override
  String get orderGroupAdded => 'Added products';

  @override
  String get orderGroupPartial => 'Partly available';

  @override
  String get orderGroupOut => 'Out of stock';

  @override
  String orderGroupTitle(String title, int count) {
    return '$title · $count';
  }

  @override
  String orderLineStockOk(int quantity, int stock) {
    return '$quantity of $stock in stock';
  }

  @override
  String orderLineStockPartial(int quantity, int stock) {
    return '$quantity, only $stock in stock';
  }

  @override
  String orderLineStockOut(int quantity) {
    return '$quantity, 0 in stock';
  }

  @override
  String orderLineVat(String amount) {
    return 'VAT $amount';
  }

  @override
  String get orderUnavailable => 'Unavailable';

  @override
  String get orderProductGone => 'Product is no longer in the catalog';

  @override
  String get orderTotalsItems => 'Items';

  @override
  String get orderTotalsPieces => 'Pieces';

  @override
  String get orderTotalsVat => 'VAT';

  @override
  String get orderTotalsSum => 'Total';

  @override
  String get orderDraftEmpty => 'No products in the draft.';

  @override
  String get orderDraftEmptyHint => 'Tap “Products” to add them.';

  @override
  String get orderDraftHint =>
      'Totals on the phone are a preview: the server sets the final prices when it accepts the order. Tap a line to change the quantity; 0 removes it.';

  @override
  String get orderAddProducts => 'Products';

  @override
  String get orderSend => 'Send';

  @override
  String get orderLineRemoved => 'Product removed from the order';

  @override
  String get orderPricesUpdatedTitle => 'Attention';

  @override
  String get orderPricesUpdated =>
      'Product prices have been updated. Please check the data in your order drafts.';

  @override
  String get orderCatalogTitle => 'Products';

  @override
  String get orderSearch => 'Name or code';

  @override
  String get orderGroups => 'Groups';

  @override
  String orderGroupsCount(int count) {
    return 'Groups · $count';
  }

  @override
  String get orderHideOutOfStock => 'Hide out of stock';

  @override
  String get orderResetFilters => 'Reset';

  @override
  String orderProducts(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count products',
      one: '1 product',
    );
    return '$_temp0';
  }

  @override
  String get orderSelectAll => 'Select all';

  @override
  String get orderNoItems => 'No items to display';

  @override
  String get orderNoPrice => 'no price';

  @override
  String orderInStock(int count) {
    return 'In stock $count';
  }

  @override
  String orderInOrder(int quantity, String sum) {
    return 'In order $quantity pcs · $sum';
  }

  @override
  String orderCatalogTotals(int lines, int quantity) {
    String _temp0 = intl.Intl.pluralLogic(
      lines,
      locale: localeName,
      other: '$lines items',
      one: '1 item',
      zero: 'no items',
    );
    return 'In order: $_temp0 · $quantity pcs';
  }

  @override
  String orderSetQuantity(int count) {
    return 'Set quantity · $count';
  }

  @override
  String orderSelect(String name) {
    return 'Select: $name';
  }

  @override
  String orderUnselect(String name) {
    return 'Unselect: $name';
  }

  @override
  String get orderProductOutOfStock => 'Product out of stock';

  @override
  String get orderPriceTypeUnresolved =>
      'Could not determine the price type for the selected products. Please add the needed products one at a time.';

  @override
  String get orderGroupsTitle => 'Product groups';

  @override
  String get orderGroupsLegend => '✓ whole group · — part';

  @override
  String orderGroupsShow(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: 'Show · $count products',
      one: 'Show · 1 product',
    );
    return '$_temp0';
  }

  @override
  String orderPickInStock(int stock) {
    return 'in stock $stock';
  }

  @override
  String orderPickInOrder(int quantity, int stock) {
    return 'in order $quantity · in stock $stock';
  }

  @override
  String get orderQuantity => 'Quantity, pcs';

  @override
  String orderQuantityHint(int max) {
    return 'At most $max. 0 removes them from the order.';
  }

  @override
  String orderQuantityMax(int max) {
    return 'Value must be at most $max';
  }

  @override
  String get orderLineDiscountLabel => 'Product discount';

  @override
  String get orderKeepAsIs => 'Keep as is';

  @override
  String get orderPreview => 'Selected total, after discounts';

  @override
  String get orderByContract => 'by contract';

  @override
  String get orderBackToDraft => 'Back to draft';

  @override
  String orderDiscountOff(String percent) {
    return '$percent% off';
  }

  @override
  String orderTotalsVatRate(String rate) {
    return 'VAT $rate%';
  }

  @override
  String orderQuantityStockHint(int max, String name) {
    return 'At most $max: the stock of $name. 0 removes them from the order.';
  }

  @override
  String countOrders(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count orders',
      one: '1 order',
    );
    return '$_temp0';
  }

  @override
  String signOutDrafts(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other:
          'You have $count order drafts. If another person signs in on this phone, they will be deleted.',
      one: 'You have 1 order draft. If another person signs in on this phone, it will be deleted.',
    );
    return '$_temp0';
  }

  @override
  String get ordersSent => 'Sent';

  @override
  String get ordersMore => 'More: delete all drafts';

  @override
  String get ordersDeleteAll => 'Delete all drafts';

  @override
  String get ordersDeleteAllConfirm =>
      'Do you really want to delete all order drafts?';

  @override
  String get ordersHint =>
      'One draft per outlet, saved as you go. Start a new order from an outlet card or from a visit.';

  @override
  String get ordersSentEmpty => 'No orders created';

  @override
  String get ordersSentHint =>
      'Orders sent in the last 90 days. They are stored on the phone and open offline; a sent order cannot be changed or cancelled.';

  @override
  String get orderDraftActions => 'Draft actions';

  @override
  String get orderOpen => 'Open';

  @override
  String get orderDelete => 'Delete';

  @override
  String get orderDeleteDraft => 'Delete draft';

  @override
  String get orderDeleteConfirm =>
      'Do you really want to delete the order draft?';

  @override
  String get orderDeleted => 'Order draft deleted';

  @override
  String get orderStatusQueued => 'Queued';

  @override
  String get orderStatusRejected => 'Rejected';

  @override
  String get orderQueuedNote => 'Sends by itself when online';

  @override
  String get orderQueuedText =>
      'The order sends by itself when the phone is online. While queued it cannot be changed; to edit it, tap “Back to draft”.';

  @override
  String get orderUnqueue => 'Back to draft';

  @override
  String get orderSending => 'Sending…';

  @override
  String get orderQueuedSaved =>
      'The order is saved and will be sent automatically';

  @override
  String orderSentNumber(int number) {
    return 'Order sent (No. $number)';
  }

  @override
  String get orderMaybeReceived =>
      'This order may already have been received. Changes made now may be ignored.';

  @override
  String get orderRejectedTitle => 'The server rejected the order';

  @override
  String get orderSendAgain => 'Send again';

  @override
  String orderRefusedDateClosed(String date) {
    return 'Delivery date $date is a closed day for the outlet. Pick another date in the details and send again.';
  }

  @override
  String get orderRefusedNoPrice =>
      'Some products have no price on the server. Remove them or change their price type and send again.';

  @override
  String get orderRefusedValidation =>
      'The server rejected the order. Check the order data and try again.';

  @override
  String get orderRefusedOther => 'Failed to send the order. Please try again.';

  @override
  String get orderLineNoPrice => 'No price on the server';

  @override
  String get orderLineRefused => 'Rejected by the server: check the line';

  @override
  String orderFieldCause(String field, String reason) {
    return '$field: $reason';
  }

  @override
  String get orderFieldRefused => 'check the value';

  @override
  String orderSentToday(String date) {
    return 'Today, $date';
  }

  @override
  String orderSentYesterday(String date) {
    return 'Yesterday, $date';
  }

  @override
  String orderSentMeta(String date, int lines) {
    String _temp0 = intl.Intl.pluralLogic(
      lines,
      locale: localeName,
      other: '$lines items',
      one: '1 item',
    );
    return 'Delivery $date · $_temp0';
  }

  @override
  String orderNumber(int number) {
    return 'No. $number';
  }

  @override
  String orderTitle(int number) {
    return 'Order No. $number';
  }

  @override
  String orderCreatedAt(String date, String time) {
    return 'Created $date at $time';
  }

  @override
  String get orderOutlet => 'Outlet';

  @override
  String get orderResponsible => 'Responsible';

  @override
  String get orderDelivery => 'Delivery';

  @override
  String get orderDiscountShort => 'Discount';

  @override
  String orderSentLines(int count) {
    return 'Items · $count';
  }

  @override
  String get orderTotalsWeight => 'Weight';

  @override
  String orderWeight(String kg) {
    return '$kg kg';
  }

  @override
  String orderSentLine(int quantity, String price) {
    return '$quantity × $price';
  }

  @override
  String get orderSentHint =>
      'Prices and totals were set by the server on acceptance; discounts are already in the price. A sent order cannot be changed or cancelled in the app.';

  @override
  String orderPercent(String percent) {
    return '$percent%';
  }

  @override
  String get orderBackToSent => 'Back to sent';

  @override
  String uploadOrder(String outlet) {
    return 'Order · $outlet';
  }

  @override
  String get orderPdf => 'PDF';

  @override
  String get orderPdfOpen => 'Order PDF';

  @override
  String get orderPdfShare => 'Share';

  @override
  String get orderPdfShareAll => 'Share: print, email, messenger';

  @override
  String orderPdfPages(int count) {
    String _temp0 = intl.Intl.pluralLogic(
      count,
      locale: localeName,
      other: '$count pages',
      one: '1 page',
    );
    return '$_temp0 · built on the phone';
  }

  @override
  String get orderPdfFailed => 'Failed to generate the document';

  @override
  String get orderDetailsLoadFailed =>
      'Failed to load order details. Check your network connection.';

  @override
  String get orderPdfDraftTitle => 'Order (draft)';

  @override
  String orderPdfGenerated(String date, String time) {
    return 'Generated $date $time';
  }

  @override
  String get orderPdfCreated => 'Created';

  @override
  String get orderPdfAddress => 'Address';

  @override
  String get orderPdfOrderDiscount => 'Order discount';

  @override
  String get orderPdfLineNo => 'No.';

  @override
  String get orderPdfProduct => 'Product';

  @override
  String get orderPdfQuantity => 'Pcs';

  @override
  String get orderPdfListPrice => 'List price';

  @override
  String get orderPdfDiscountedPrice => 'Discounted price';

  @override
  String get orderPdfLineDiscount => 'Disc.';

  @override
  String get orderPdfSum => 'Amount';

  @override
  String get orderPdfWeight => 'Kg';

  @override
  String orderPdfDraftNote(String currency) {
    return 'Amounts are a preview; the server sets final prices when it accepts the order. Currency: $currency.';
  }

  @override
  String orderPdfSentNote(String currency) {
    return 'Prices were set by the server on acceptance; discounts are already in the price. Currency: $currency.';
  }

  @override
  String get orderPdfFile => 'Order';

  @override
  String get orderPdfOutletCode => 'Outlet code';

  @override
  String get photoCaptureFailed => 'The photo was not saved. Take it again.';

  @override
  String get photoCaptureFlash => 'Flash';

  @override
  String get photoCaptureTakePhoto => 'Take the photo';

  @override
  String get photoCaptureDone => 'Done';

  @override
  String get photoCaptureDenied =>
      'The app has no access to the camera. Allow it in the phone settings.';

  @override
  String get photoCaptureSettings => 'Settings';

  @override
  String get photoCaptureOpenFailed => 'The camera did not start.';

  @override
  String get photoCaptureRetry => 'Try again';

  @override
  String get photoCaptureDelete => 'Delete the photo';
}
