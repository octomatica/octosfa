import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:workmanager/workmanager.dart';

import '../config/app_config.dart';
import '../errors/error_reporting.dart';
import 'background_tasks.dart';
import 'background_upload.dart';

/// [BackgroundTasks] of the OS through the workmanager plugin, the only file that imports it
/// (`test/architecture_test.dart`): WorkManager on Android, BGTaskScheduler on iOS (ADR-0022).
class OsBackgroundTasks implements BackgroundTasks {
  const OsBackgroundTasks();

  /// Registers [backgroundDispatcher] with the plugin; once per start of the app.
  static Future<void> initialize() =>
      Workmanager().initialize(backgroundDispatcher);

  static final _network = Constraints(networkType: NetworkType.connected);

  @override
  Future<void> scheduleUpload() => Platform.isIOS
      // iOS: a processing task; when it runs is up to iOS (В3, ADR-0015).
      ? Workmanager().registerProcessingTask(
          uploadTask,
          uploadTask,
          constraints: _network,
        )
      : Workmanager().registerOneOffTask(
          uploadTask,
          uploadTask,
          constraints: _network,
          existingWorkPolicy: ExistingWorkPolicy.keep,
          backoffPolicy: BackoffPolicy.exponential,
          backoffPolicyDelay: const Duration(seconds: 30),
        );
}

/// Entry point of the background isolate: the plugin runs it on its own Flutter engine.
@pragma('vm:entry-point')
void backgroundDispatcher() {
  Workmanager().executeTask((task, _) async {
    WidgetsFlutterBinding.ensureInitialized();
    final config = AppConfig.fromEnvironment();
    var done = false;
    await ErrorReporting.runBackground(config, () async {
      done = await backgroundUpload(
        config,
        onSkipped: ErrorReporting.backgroundSkipped,
        onError: ErrorReporting.report,
      );
    });
    return done;
  });
}
