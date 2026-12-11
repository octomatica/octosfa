import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart' show HttpClientAdapter;
import 'package:flutter/widgets.dart';
import 'package:path_provider/path_provider.dart';

import '../auth/initial_login.dart';
import '../auth/sign_out_reason.dart';
import '../background/background_tasks.dart';
import '../background/os_background_tasks.dart';
import '../config/app_config.dart';
import '../device/device_registration.dart';
import '../errors/error_reporting.dart';
import '../l10n/language.dart';
import '../push/firebase_push.dart';
import '../push/push_messaging.dart';
import '../reminders/end_of_day_reminder.dart';
import '../reminders/local_notifications.dart';
import '../security/secure_store.dart';
import '../sync/process_ports.dart';
import 'app_loader.dart';
import 'package_resources.dart';
import 'dependencies.dart';
import 'version.dart';

/// How OctoSFA runs (ADR-0145): as its own app or inside a host app.
enum SfaMode {
  /// OctoSFA's own app (`lib/main.dart`): its data in the support directory of the app, as always.
  standalone,

  /// Inside a host app (field1.pro): its data in `<support>/sfa`, apart from the host's files
  /// (p. 9); the flavor of the build is the host's, not OctoSFA's.
  embedded;

  /// The directory of OctoSFA's data in [support], the support directory of the app. A fixed rule,
  /// not a free path: a background task finds the same directory without the host's code.
  Directory dataRoot(Directory support) => switch (this) {
    SfaMode.standalone => support,
    SfaMode.embedded => Directory('${support.path}/sfa'),
  };
}

/// Starts OctoSFA and returns its root widget (ADR-0145 p. 3): what `lib/main.dart` does, without
/// `runApp` and without starting Sentry. OctoSFA's own app runs the widget under its Sentry; a host
/// app owns the one Sentry of the process and shows the widget where it wants.
///
/// - [mode]: where the data goes and whether the flavor is OctoSFA's (see [SfaMode]).
/// - [onSignedOut]: the session ended — «Sign out», an expired session or a revoked access —
///   with the reason ([SfaApp.onSignedOut]); the host shows its shared sign-in screen. Embedded
///   mode only: OctoSFA's own app ignores it and shows its own sign-in screen, as before.
/// - [initialLogin]: the email (and the password) of the host's sign-in form.
/// - [backgroundTasks]: names of the background tasks of the OS, those of `Info.plist` and
///   `AppDelegate` of the app (p. 10).
/// - [storeUrl]: the host's store page for «Update the app» (p. 8); null — no such button.
/// - [config]: the build configuration; by default the `SFA_*` dart-defines (p. 6).
///
/// The API sees OctoSFA's own version [sfaVersion] (p. 8). [platform] replaces the plugins in tests.
///
/// Throws [StateError] when [mode] does not match the build (ADR-0145 p. 7): [SfaMode.embedded]
/// needs `--dart-define=SFA_EMBEDDED=true` and the host's notification icon
/// `--dart-define=SFA_NOTIFICATION_ICON=@drawable/<name>`, [SfaMode.standalone] a build without
/// `SFA_EMBEDDED`. Otherwise the icons and assets of OctoSFA would silently not resolve and its
/// notifications would not start.
Future<Widget> startSfa({
  SfaMode mode = SfaMode.standalone,
  void Function(SfaSignOutReason reason)? onSignedOut,
  SfaLogin? initialLogin,
  SfaBackgroundTaskIds backgroundTasks = SfaBackgroundTaskIds.standalone,
  Uri? storeUrl,
  AppConfig? config,
  @visibleForTesting SfaPlatform platform = const SfaPlatform(),
}) async {
  checkSfaBuild(
    mode,
    embeddedBuild: platform.embeddedBuild,
    notificationIcon: platform.notificationIconSet,
  );
  WidgetsFlutterBinding.ensureInitialized();
  final app =
      config ?? AppConfig.fromEnvironment(embedded: mode == SfaMode.embedded);
  // Inside a host the release of an event is the host's: the tag tells OctoSFA's version.
  unawaited(ErrorReporting.tagVersion());
  await platform.initializeBackground();
  final dataRoot = mode.dataRoot(await platform.supportDirectory());
  await dataRoot.create(recursive: true);
  // Before the first screen: even a start-up error is in the chosen language (ADR-0094).
  final language = LanguageController.load(
    LanguageStore(dataRoot),
    onError: ErrorReporting.report,
  );
  // Push (ADR-0116): null without the Firebase config of the build, then the app works without.
  final push = await platform.startPush();
  return AppLoader(
    language: language,
    initialLogin: initialLogin,
    onSignedOut: mode == SfaMode.embedded ? onSignedOut : null,
    create: () => AppDependencies.create(
      app,
      store: platform.store,
      dataDirectory: dataRoot,
      device: platform.device,
      http: platform.http,
      onDatabaseReset: ErrorReporting.databaseReset,
      onSyncError: ErrorReporting.report,
      // One sync session in the process, the background task's included (ADR-0022 p. 3).
      lock: SessionLock(platform.ports),
      background: platform.backgroundTasks(backgroundTasks),
      notifications: platform.notifications,
      appVersion: sfaVersion,
      language: language,
      messaging: push,
      pushNotices: platform.pushNotices,
      storeUrl: storeUrl,
    ),
  );
}

/// Fails when [mode] does not match the build: whether it was built with `SFA_EMBEDDED=true`
/// ([embeddedBuild], by default [sfaEmbedded]). The fonts and assets of OctoSFA are taken under
/// `packages/sfa/` only in such a build (ADR-0145 p. 7). An embedded build also names the host's
/// notification icon ([notificationIcon], by default [sfaNotificationIconSet]): OctoSFA's own
/// [standaloneNotificationIcon] is not in the host's APK.
@visibleForTesting
void checkSfaBuild(
  SfaMode mode, {
  bool embeddedBuild = sfaEmbedded,
  bool notificationIcon = sfaNotificationIconSet,
}) {
  switch ((mode, embeddedBuild)) {
    case (SfaMode.embedded, false):
      throw StateError(
        'OctoSFA runs embedded (SfaMode.embedded), but the host app is built without '
        '--dart-define=SFA_EMBEDDED=true: the icons and assets of OctoSFA would not resolve. '
        'Build every flavor of the host with --dart-define=SFA_EMBEDDED=true.',
      );
    case (SfaMode.standalone, true):
      throw StateError(
        'OctoSFA runs standalone (SfaMode.standalone), but the app is built with '
        '--dart-define=SFA_EMBEDDED=true: the icons and assets of OctoSFA would not resolve. '
        'Build OctoSFA\'s own app without --dart-define=SFA_EMBEDDED=true.',
      );
    case (SfaMode.embedded, true) when !notificationIcon:
      throw StateError(
        'OctoSFA runs embedded (SfaMode.embedded), but the host app is built without '
        '--dart-define=SFA_NOTIFICATION_ICON: OctoSFA\'s own $standaloneNotificationIcon is not '
        'in the host\'s APK and its notifications would not start. Build every flavor of the host '
        'with --dart-define=SFA_NOTIFICATION_ICON=@drawable/<the host\'s status bar icon>.',
      );
    case (SfaMode.embedded, true) || (SfaMode.standalone, false):
      return;
  }
}

/// The plugins [startSfa] runs on; tests replace them. Each default is the real one.
class SfaPlatform {
  const SfaPlatform({
    this.supportDirectory = getApplicationSupportDirectory,
    this.initializeBackground = OsBackgroundTasks.initialize,
    this.startPush = _firebasePush,
    this.backgroundTasks = _osBackgroundTasks,
    this.notifications = const LocalNotifications(),
    this.pushNotices = const PushLocalNotifications(),
    this.ports = const IsolatePortRegistry(),
    this.store,
    this.device,
    this.http,
    this.embeddedBuild = sfaEmbedded,
    this.notificationIconSet = sfaNotificationIconSet,
  });

  /// The support directory of the app (`path_provider`).
  final Future<Directory> Function() supportDirectory;

  /// Registers the background dispatcher with the OS (ADR-0022).
  final Future<void> Function() initializeBackground;

  /// Firebase messaging; null without Firebase.
  final Future<PushMessaging?> Function() startPush;

  /// The background tasks of the OS with these names; null — none.
  final BackgroundTasks? Function(SfaBackgroundTaskIds ids) backgroundTasks;

  /// The local notifications of the reminder; null — none.
  final Notifications? notifications;

  /// Push notices on the screen; null — no push.
  final PushNotices? pushNotices;

  /// Names of the ports of the process (the sync lock).
  final PortRegistry ports;

  /// Secure storage, device facts and the network; null — the platform's.
  final SecureStore? store;
  final DeviceRegistrationSource? device;
  final HttpClientAdapter? http;

  /// Whether the build has `SFA_EMBEDDED=true` ([sfaEmbedded]); tests run both modes in one build.
  final bool embeddedBuild;

  /// Whether the build names the notification icon ([sfaNotificationIconSet]).
  final bool notificationIconSet;
}

Future<PushMessaging?> _firebasePush() =>
    FirebasePush.start(onError: ErrorReporting.report);

BackgroundTasks _osBackgroundTasks(SfaBackgroundTaskIds ids) =>
    OsBackgroundTasks(ids: ids);
