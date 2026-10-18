import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:sentry_flutter/sentry_flutter.dart';
import 'package:sfa/background/background_tasks.dart';
import 'package:sfa/background/os_background_tasks.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/errors/error_reporting.dart';
import 'package:workmanager/workmanager.dart';

/// The plugin's platform side: keeps what the app asked for.
class _Platform extends WorkmanagerPlatform {
  final calls = <String, Map<String, Object?>>{};
  Object? initializeError;

  @override
  Future<void> initialize(
    Function callbackDispatcher, {
    bool isInDebugMode = false,
  }) async {
    if (initializeError != null) throw initializeError!;
    calls['initialize'] = {'dispatcher': callbackDispatcher};
  }

  @override
  Future<void> registerOneOffTask(
    String uniqueName,
    String taskName, {
    Map<String, dynamic>? inputData,
    Duration? initialDelay,
    Constraints? constraints,
    ExistingWorkPolicy? existingWorkPolicy,
    BackoffPolicy? backoffPolicy,
    Duration? backoffPolicyDelay,
    String? tag,
    OutOfQuotaPolicy? outOfQuotaPolicy,
    ForegroundServiceConfig? foregroundServiceConfig,
    bool expedited = false,
  }) async => calls['oneOff'] = {
    'uniqueName': uniqueName,
    'taskName': taskName,
    'network': constraints?.networkType,
    'policy': existingWorkPolicy,
    'backoff': backoffPolicy,
    'delay': backoffPolicyDelay,
  };

  @override
  Future<void> registerProcessingTask(
    String uniqueName,
    String taskName, {
    Duration? initialDelay,
    Map<String, dynamic>? inputData,
    Constraints? constraints,
  }) async => calls['processing'] = {
    'uniqueName': uniqueName,
    'taskName': taskName,
    'network': constraints?.networkType,
  };
}

/// Keeps the events of the envelopes instead of sending them.
class _Transport implements Transport {
  final events = <Map<String, dynamic>>[];

  @override
  Future<SentryId?> send(SentryEnvelope envelope) async {
    for (final item in envelope.items) {
      if (item.header.type == 'event') {
        events.add(
          jsonDecode(utf8.decode(await item.dataFactory()))
              as Map<String, dynamic>,
        );
      }
    }
    return SentryId.newId();
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late _Platform platform;

  setUp(() {
    Workmanager(); // Picks its own platform once; the fake replaces it after.
    platform = _Platform();
    WorkmanagerPlatform.instance = platform;
  });

  test('initialize registers the background dispatcher', () async {
    await OsBackgroundTasks.initialize();
    expect(platform.calls['initialize'], {'dispatcher': backgroundDispatcher});
  });

  test('a plugin failing to initialize is reported, not thrown', () async {
    platform.initializeError = StateError('no plugin');
    final errors = <Object>[];

    await OsBackgroundTasks.initialize(onError: (e, _) async => errors.add(e));

    expect(errors.single, isA<StateError>());
  });

  test(
    'Android: a one-off task with network, kept if waiting, backoff from 30 s',
    () async {
      await const OsBackgroundTasks(ios: false).scheduleUpload();
      expect(platform.calls['oneOff'], {
        'uniqueName': uploadTask,
        'taskName': uploadTask,
        'network': NetworkType.connected,
        'policy': ExistingWorkPolicy.keep,
        'backoff': BackoffPolicy.exponential,
        'delay': const Duration(seconds: 30),
      });
      expect(platform.calls, isNot(contains('processing')));
    },
  );

  test('iOS: a processing task under the id of Info.plist', () async {
    await const OsBackgroundTasks(ios: true).scheduleUpload();
    expect(platform.calls['processing'], {
      'uniqueName': uploadTask,
      'taskName': uploadTask,
      'network': NetworkType.connected,
    });
    expect(platform.calls, isNot(contains('oneOff')));
  });

  group('the task in the background isolate', () {
    final noSentry = AppConfig.parse('https://api.example.test');

    test('answers what the upload answered', () async {
      expect(
        await runUploadTask(config: noSentry, upload: (_) async => true),
        isTrue,
      );
      expect(
        await runUploadTask(config: noSentry, upload: (_) async => false),
        isFalse,
      );
    });

    test(
      'ADR-0022 p. 5: its events are tagged background, Sentry closed after',
      () async {
        PackageInfo.setMockInitialValues(
          appName: 'sfa',
          packageName: 'io.octomatica.sfa',
          version: '1.0.0',
          buildNumber: '7',
          buildSignature: '',
        );
        final transport = _Transport();
        final config = AppConfig.parse(
          'https://api.example.test',
          sentryDsn: 'https://public@sentry.example.test/1',
          sentryEnvironment: 'staging',
        );

        await ErrorReporting.runBackground(config, () async {
          await ErrorReporting.backgroundSkipped('key_missing');
          await ErrorReporting.report(StateError('x'), StackTrace.empty);
        }, transport: transport);

        expect(transport.events, hasLength(2));
        for (final event in transport.events) {
          expect(event['tags'], containsPair('background', 'true'));
          expect(event['environment'], 'staging');
          expect(event['release'], 'io.octomatica.sfa@1.0.0+7');
        }
        expect(
          jsonEncode(transport.events.first),
          contains('background upload skipped: key_missing'),
        );
        expect(Sentry.isEnabled, isFalse);
      },
    );
  });
}
