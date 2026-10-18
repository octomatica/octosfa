import 'package:flutter/widgets.dart';

import 'app/app_loader.dart';
import 'background/os_background_tasks.dart';
import 'app/dependencies.dart';
import 'config/app_config.dart';
import 'errors/error_reporting.dart';
import 'sync/process_ports.dart';

Future<void> main() async {
  final config = AppConfig.fromEnvironment();
  // Sentry first, so errors of the start-up are reported too (off without SENTRY_DSN).
  await ErrorReporting.run(config, () async {
    WidgetsFlutterBinding.ensureInitialized();
    // Without the background task the app still works: it sends when open (ADR-0022).
    try {
      await OsBackgroundTasks.initialize();
    } catch (error, stack) {
      await ErrorReporting.report(error, stack);
    }
    runApp(
      AppLoader(
        create: () => AppDependencies.create(
          config,
          onDatabaseReset: ErrorReporting.databaseReset,
          onSyncError: ErrorReporting.report,
          // One sync session in the process, the background task's included (ADR-0022 p. 3).
          lock: SessionLock(const IsolatePortRegistry()),
          background: const OsBackgroundTasks(),
        ),
      ),
    );
  });
}
