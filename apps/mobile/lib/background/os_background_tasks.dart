import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:workmanager/workmanager.dart';

import '../config/app_config.dart';
import '../device/device_registration.dart';
import '../errors/error_reporting.dart';
import 'background_tasks.dart';
import 'background_upload.dart';

/// [BackgroundTasks] of the OS through the workmanager plugin, the only file that imports it
/// (`test/architecture_test.dart`): WorkManager on Android, BGTaskScheduler on iOS (ADR-0022).
class OsBackgroundTasks implements BackgroundTasks {
  const OsBackgroundTasks({this.ios});

  /// Stands for the platform in tests.
  final bool? ios;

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
void backgroundDispatcher() =>
    Workmanager().executeTask((_, _) => runUploadTask());

/// The upload task of the background isolate under Sentry (ADR-0022 p. 5): true when the OS may
/// forget it, false to run it again (p. 2).
Future<bool> runUploadTask({
  AppConfig? config,
  Future<bool> Function(AppConfig config) upload = _upload,
}) async {
  WidgetsFlutterBinding.ensureInitialized();
  final app = config ?? AppConfig.fromEnvironment();
  var done = false;
  await ErrorReporting.runBackground(app, () async => done = await upload(app));
  return done;
}

Future<bool> _upload(AppConfig config) async {
  String? version;
  try {
    version = await installedAppVersion();
  } catch (error, stack) {
    // The outbox still goes: the server never refuses it by version (ADR-0041).
    ErrorReporting.report(error, stack);
  }
  return backgroundUpload(
    config,
    onSkipped: ErrorReporting.backgroundSkipped,
    onError: ErrorReporting.report,
    appVersion: version,
  );
}
