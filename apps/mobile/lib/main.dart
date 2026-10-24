import 'package:flutter/widgets.dart';
import 'package:path_provider/path_provider.dart';

import 'app/app_loader.dart';
import 'background/os_background_tasks.dart';
import 'app/dependencies.dart';
import 'config/app_config.dart';
import 'device/device_registration.dart';
import 'errors/error_reporting.dart';
import 'l10n/language.dart';
import 'push/firebase_push.dart';
import 'reminders/local_notifications.dart';
import 'sync/process_ports.dart';

Future<void> main() async {
  final config = AppConfig.fromEnvironment();
  // Sentry first, so errors of the start-up are reported too (off without SENTRY_DSN).
  await ErrorReporting.run(config, () async {
    WidgetsFlutterBinding.ensureInitialized();
    await OsBackgroundTasks.initialize();
    // Before the first screen: even a start-up error is in the chosen language (ADR-0094).
    final language = LanguageController.load(
      LanguageStore(await getApplicationSupportDirectory()),
      onError: ErrorReporting.report,
    );
    // Push (ADR-0116): null without the Firebase config of the build, then the app works without.
    final push = await FirebasePush.start(onError: ErrorReporting.report);
    runApp(
      AppLoader(
        language: language,
        create: () async => AppDependencies.create(
          config,
          onDatabaseReset: ErrorReporting.databaseReset,
          onSyncError: ErrorReporting.report,
          // One sync session in the process, the background task's included (ADR-0022 p. 3).
          lock: SessionLock(const IsolatePortRegistry()),
          background: const OsBackgroundTasks(),
          notifications: const LocalNotifications(),
          appVersion: await installedAppVersion(),
          language: language,
          messaging: push,
          pushNotices: const PushLocalNotifications(),
        ),
      ),
    );
  });
}
