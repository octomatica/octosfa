import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:workmanager/workmanager.dart';

import '../app/mode.dart';
import '../app/version.dart';
import '../config/app_config.dart';
import '../errors/error_reporting.dart';
import '../l10n/language.dart';
import '../reminders/end_of_day_reminder.dart';
import '../reminders/local_notifications.dart';
import '../security/secure_store.dart';
import 'background_sync.dart';
import 'background_tasks.dart';

/// [BackgroundTasks] of the OS through the workmanager plugin, the only file that imports it
/// (`test/architecture_test.dart`): WorkManager on Android, BGTaskScheduler on iOS (ADR-0022,
/// ADR-0046).
class OsBackgroundTasks implements BackgroundTasks {
  const OsBackgroundTasks({
    this.ios,
    this.ids = SfaBackgroundTaskIds.standalone,
  });

  /// Stands for the platform in tests.
  final bool? ios;

  /// Names of the tasks: OctoSFA's own, or those of the host app (ADR-0145 p. 10).
  final SfaBackgroundTaskIds ids;

  /// Registers [backgroundDispatcher] with the plugin; once per start of the app. A failure is
  /// reported, not thrown: without the task the app still sends when open (ADR-0022).
  static Future<void> initialize({
    Future<void> Function(Object error, StackTrace stack) onError =
        ErrorReporting.report,
  }) async {
    try {
      await Workmanager().initialize(backgroundDispatcher);
    } catch (error, stack) {
      await onError(error, stack);
    }
  }

  static final _network = Constraints(networkType: NetworkType.connected);

  @override
  Future<void> scheduleUpload() => (ios ?? Platform.isIOS)
      // iOS: a processing task; when it runs is up to iOS (В3, ADR-0015).
      ? Workmanager().registerProcessingTask(
          ids.upload,
          ids.upload,
          constraints: _network,
        )
      : Workmanager().registerOneOffTask(
          ids.upload,
          ids.upload,
          constraints: _network,
          existingWorkPolicy: ExistingWorkPolicy.keep,
          backoffPolicy: BackoffPolicy.exponential,
          backoffPolicyDelay: const Duration(seconds: 30),
        );

  /// Every 15 minutes at best: the shortest period of WorkManager; on iOS a BGAppRefreshTask that
  /// iOS runs when it sees fit, not before [syncPeriod].
  static const syncPeriod = Duration(minutes: 15);

  @override
  Future<void> schedulePeriodicSync() => (ios ?? Platform.isIOS)
      ? Workmanager().registerPeriodicTask(
          ids.sync,
          ids.sync,
          initialDelay: syncPeriod,
          constraints: _network,
        )
      : Workmanager().registerPeriodicTask(
          ids.sync,
          ids.sync,
          frequency: syncPeriod,
          constraints: _network,
          // A schedule already running keeps its timing; a changed one is updated in place.
          existingWorkPolicy: ExistingPeriodicWorkPolicy.update,
          backoffPolicy: BackoffPolicy.exponential,
          backoffPolicyDelay: const Duration(seconds: 30),
        );

  /// Android: a one-off sync task ([SfaBackgroundTaskIds.sync]) with network after a push that asks for a sync (ADR-0120). A
  /// sync of an earlier push still waiting or running is followed by this one, not replaced: what
  /// changed after its pull comes too.
  Future<void> schedulePushSync() => Workmanager().registerOneOffTask(
    ids.pushSync,
    ids.sync,
    constraints: _network,
    // appendOrReplace in WorkManager.
    existingWorkPolicy: ExistingWorkPolicy.update,
    backoffPolicy: BackoffPolicy.exponential,
    backoffPolicyDelay: const Duration(seconds: 30),
  );

  @override
  Future<void> cancelPeriodicSync() =>
      Workmanager().cancelByUniqueName(ids.sync);
}

/// Entry point of the background isolate: the plugin runs it on its own Flutter engine. Both tasks
/// run the same full session (ADR-0046).
@pragma('vm:entry-point')
void backgroundDispatcher() =>
    Workmanager().executeTask((_, _) => runSyncTask());

/// A task of the background isolate under Sentry (ADR-0022 p. 5): true when the OS may forget it,
/// false to run it again (p. 2).
///
/// The isolate starts without the host's code: the configuration and the data root are those of the
/// build ([buildMode], ADR-0145 p. 7, p. 9).
Future<bool> runSyncTask({
  AppConfig? config,
  Future<bool> Function(AppConfig config) sync = _sync,
}) async {
  WidgetsFlutterBinding.ensureInitialized();
  final app =
      config ??
      AppConfig.fromEnvironment(embedded: buildMode == SfaMode.embedded);
  var done = false;
  await ErrorReporting.runBackground(app, () async => done = await sync(app));
  return done;
}

Future<bool> _sync(AppConfig config) async =>
    // `<support>/sfa` inside a host app, as the app's own isolate (ADR-0145 p. 9).
    syncTaskSession(config, await buildDataRoot());

/// The session of [runSyncTask] on the data in [dataRoot]. [onSkipped] and [store] stand for
/// Sentry and the secure storage in tests.
@visibleForTesting
Future<bool> syncTaskSession(
  AppConfig config,
  Directory dataRoot, {
  void Function(String reason) onSkipped = ErrorReporting.backgroundSkipped,
  SecureStore? store,
}) {
  return backgroundSync(
    config,
    dataDirectory: dataRoot,
    store: store,
    onSkipped: onSkipped,
    onError: ErrorReporting.report,
    // OctoSFA's own version, also inside a host app (ADR-0145 p. 8).
    appVersion: sfaVersion,
    afterSession: (deps) async {
      // The language the user chose in the app, read again: it may have changed since.
      final language = LanguageController.load(
        LanguageStore(dataRoot),
        onError: ErrorReporting.report,
      );
      await EndOfDayReminder(
        deps.database,
        const LocalNotifications(),
        onError: ErrorReporting.report,
        strings: language.strings,
      ).update();
    },
  );
}
