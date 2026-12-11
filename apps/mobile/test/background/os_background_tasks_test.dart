import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:sentry_flutter/sentry_flutter.dart';
import 'package:sfa/app/mode.dart';
import 'package:sfa/app/version.dart';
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
  Future<void> registerPeriodicTask(
    String uniqueName,
    String taskName, {
    Duration? frequency,
    Duration? flexInterval,
    Map<String, dynamic>? inputData,
    Duration? initialDelay,
    Constraints? constraints,
    ExistingPeriodicWorkPolicy? existingWorkPolicy,
    BackoffPolicy? backoffPolicy,
    Duration? backoffPolicyDelay,
    String? tag,
    ForegroundServiceConfig? foregroundServiceConfig,
  }) async => calls['periodic'] = {
    'uniqueName': uniqueName,
    'taskName': taskName,
    'frequency': frequency,
    'initialDelay': initialDelay,
    'network': constraints?.networkType,
    'policy': existingWorkPolicy,
  };

  @override
  Future<void> cancelByUniqueName(String uniqueName) async =>
      calls['cancel'] = {'uniqueName': uniqueName};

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
  _Transport({this.delay = Duration.zero});

  /// How long the network takes: a slow send must not be cut off by `close`.
  final Duration delay;
  final events = <Map<String, dynamic>>[];

  @override
  Future<SentryId?> send(SentryEnvelope envelope) async {
    await Future<void>.delayed(delay);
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

  test('ADR-0120 Android: a push sync is a one-off sync task under its own '
      'name, after a running one', () async {
    await const OsBackgroundTasks(ios: false).schedulePushSync();
    expect(platform.calls['oneOff'], {
      'uniqueName': pushSyncTask,
      'taskName': syncTask,
      'network': NetworkType.connected,
      'policy': ExistingWorkPolicy.update,
      'backoff': BackoffPolicy.exponential,
      'delay': const Duration(seconds: 30),
    });
    expect(pushSyncTask, isNot(syncTask), reason: 'the periodic task stays');
  });

  test('iOS: a processing task under the id of Info.plist', () async {
    await const OsBackgroundTasks(ios: true).scheduleUpload();
    expect(platform.calls['processing'], {
      'uniqueName': uploadTask,
      'taskName': uploadTask,
      'network': NetworkType.connected,
    });
    expect(platform.calls, isNot(contains('oneOff')));
  });

  test('ADR-0046 Android: a periodic sync every 15 minutes with network, updated in place', () async {
    await const OsBackgroundTasks(ios: false).schedulePeriodicSync();
    expect(platform.calls['periodic'], {
      'uniqueName': syncTask,
      'taskName': syncTask,
      'frequency': const Duration(minutes: 15),
      'initialDelay': null,
      'network': NetworkType.connected,
      'policy': ExistingPeriodicWorkPolicy.update,
    });
  });

  test('ADR-0046 iOS: an app refresh task, not before 15 minutes', () async {
    await const OsBackgroundTasks(ios: true).schedulePeriodicSync();
    expect(platform.calls['periodic'], {
      'uniqueName': syncTask,
      'taskName': syncTask,
      'frequency': null,
      'initialDelay': const Duration(minutes: 15),
      'network': NetworkType.connected,
      'policy': null,
    });
  });

  test(
    'ADR-0145 p. 10: a host app schedules the tasks under its own names',
    () async {
      const ids = SfaBackgroundTaskIds.withPrefix('ly.automatica.octosfa');
      expect(SfaBackgroundTaskIds.standalone.upload, uploadTask);
      expect(SfaBackgroundTaskIds.standalone.sync, syncTask);
      expect(SfaBackgroundTaskIds.standalone.pushSync, pushSyncTask);
      expect(
        [ids.upload, ids.sync, ids.pushSync],
        [
          'ly.automatica.octosfa.upload',
          'ly.automatica.octosfa.sync',
          'ly.automatica.octosfa.sync.push',
        ],
      );

      await const OsBackgroundTasks(ios: false, ids: ids).scheduleUpload();
      expect(platform.calls['oneOff']?['uniqueName'], ids.upload);
      expect(platform.calls['oneOff']?['taskName'], ids.upload);
      await const OsBackgroundTasks(ios: true, ids: ids).scheduleUpload();
      expect(platform.calls['processing']?['uniqueName'], ids.upload);
      for (final ios in [false, true]) {
        await OsBackgroundTasks(ios: ios, ids: ids).schedulePeriodicSync();
        expect(platform.calls['periodic']?['uniqueName'], ids.sync);
        expect(platform.calls['periodic']?['taskName'], ids.sync);
      }
      await const OsBackgroundTasks(ids: ids).schedulePushSync();
      expect(platform.calls['oneOff']?['uniqueName'], ids.pushSync);
      expect(platform.calls['oneOff']?['taskName'], ids.sync);
      await const OsBackgroundTasks(ids: ids).cancelPeriodicSync();
      expect(platform.calls['cancel'], {'uniqueName': ids.sync});
    },
  );

  test('signing out cancels the periodic sync', () async {
    await const OsBackgroundTasks(ios: false).cancelPeriodicSync();
    expect(platform.calls['cancel'], {'uniqueName': syncTask});
  });

  group('the task in the background isolate', () {
    final noSentry = AppConfig.parse('https://api.example.test');

    test('answers what the upload answered', () async {
      expect(
        await runSyncTask(config: noSentry, sync: (_) async => true),
        isTrue,
      );
      expect(
        await runSyncTask(config: noSentry, sync: (_) async => false),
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
          contains('background sync skipped: key_missing'),
        );
        expect(Sentry.isEnabled, isFalse);
      },
    );

    test('ADR-0145 p. 5: inside a host app its events carry system=octosfa and '
        'sfa_version', () async {
      final transport = _Transport();
      final config = AppConfig.parse(
        'https://api.example.test',
        sentryDsn: 'https://public@sentry.example.test/1',
      );

      await ErrorReporting.runBackground(
        config,
        () => ErrorReporting.report(StateError('x'), StackTrace.empty),
        transport: transport,
        mode: SfaMode.embedded,
      );
      await ErrorReporting.runBackground(
        config,
        () => ErrorReporting.report(StateError('y'), StackTrace.empty),
        transport: transport,
      );

      final [embedded, standalone] = transport.events;
      expect(embedded['tags'], containsPair('system', 'octosfa'));
      expect(embedded['tags'], containsPair('sfa_version', sfaVersion));
      expect(embedded['tags'], containsPair('background', 'true'));
      expect(standalone['tags'], isNot(contains('system')));
      expect(standalone['tags'], containsPair('sfa_version', sfaVersion));
    });

    test('ADR-0145 p. 5: an isolate whose Sentry runs keeps it (iOS: a push '
        'comes to the app\'s isolate, the host\'s Sentry)', () async {
      final host = _Transport();
      await Sentry.init((options) {
        options
          ..dsn = 'https://public@sentry.example.test/2'
          ..transport = host;
      });
      addTearDown(Sentry.close);
      final own = _Transport();
      final config = AppConfig.parse(
        'https://api.example.test',
        sentryDsn: 'https://public@sentry.example.test/1',
      );

      await ErrorReporting.runBackground(
        config,
        () => ErrorReporting.report(StateError('x'), StackTrace.empty),
        transport: own,
      );

      expect(Sentry.isEnabled, isTrue, reason: 'not closed');
      expect(own.events, isEmpty);
      expect(host.events, hasLength(1));
    });

    test(
      'ADR-0145 p. 9: the data root of the build; standalone here',
      () async {
        expect(buildMode, SfaMode.standalone);
        final support = Directory('/support');
        expect(buildMode.dataRoot(support).path, '/support');
        expect(
          (await buildDataRoot(support: () async => support)).path,
          '/support',
        );
      },
    );

    group(
      'ADR-0145 p. 9: the session of the task opens the data root it is given',
      () {
        late Directory root;
        setUp(() {
          root = Directory.systemTemp.createTempSync('sfa_root_');
          FlutterSecureStorage.setMockInitialValues({});
        });
        tearDown(() => root.deleteSync(recursive: true));

        Future<List<String>> skipped() async {
          final reasons = <String>[];
          expect(
            await syncTaskSession(noSentry, root, onSkipped: reasons.add),
            isTrue,
            reason: 'nothing a task may do: the OS forgets it',
          );
          return reasons;
        }

        test('no database there: skipped as missing', () async {
          expect(await skipped(), ['database_missing']);
        });

        test(
          'the database there, its key not: it was looked for in this root',
          () async {
            File('${root.path}/sfa.db').writeAsStringSync('');
            expect(await skipped(), ['key_missing']);
            expect(
              File('${root.path}/sfa.db').existsSync(),
              isTrue,
              reason: 'never deleted',
            );
          },
        );
      },
    );

    test(
      'a running Sentry still sends what the task reported before it returns',
      () async {
        final transport = _Transport(delay: const Duration(milliseconds: 50));
        await Sentry.init((options) {
          options
            ..dsn = 'https://public@sentry.example.test/2'
            ..transport = transport;
        });
        addTearDown(Sentry.close);
        // ignore: prefer_function_declarations_over_variables
        void Function(Object error, StackTrace stack) onError = (e, s) =>
            ErrorReporting.report(e, s);

        await ErrorReporting.runBackground(
          AppConfig.parse(
            'https://api.example.test',
            sentryDsn: 'https://public@sentry.example.test/1',
          ),
          () async => onError(StateError('x'), StackTrace.empty),
        );

        expect(transport.events, hasLength(1));
      },
    );

    group('SfaBackgroundTaskIds kept for a push in the background', () {
      late Directory root;
      setUp(() => root = Directory.systemTemp.createTempSync('sfa_ids_'));
      tearDown(() => root.deleteSync(recursive: true));

      test('come back as saved', () async {
        const host = SfaBackgroundTaskIds.withPrefix('ly.automatica.octosfa');
        await host.save(root);
        expect(SfaBackgroundTaskIds.load(root), host);
        expect(SfaBackgroundTaskIds.load(root).hashCode, host.hashCode);
        expect(host, isNot(SfaBackgroundTaskIds.standalone));
        expect(
          SfaBackgroundTaskIds.load(root).pushSync,
          'ly.automatica.octosfa.sync.push',
        );
      });

      test('none or broken: OctoSFA\'s own', () {
        expect(
          SfaBackgroundTaskIds.load(root),
          SfaBackgroundTaskIds.standalone,
        );
        File('${root.path}/${SfaBackgroundTaskIds.fileName}')
            .writeAsStringSync('{"upload": 1}');
        expect(
          SfaBackgroundTaskIds.load(root),
          SfaBackgroundTaskIds.standalone,
        );
        File('${root.path}/${SfaBackgroundTaskIds.fileName}')
            .writeAsStringSync('not json');
        expect(
          SfaBackgroundTaskIds.load(root),
          SfaBackgroundTaskIds.standalone,
        );
      });
    });

    test('#123: a report nobody awaits (the sync\'s onError) still goes before Sentry closes', () async {
      final transport = _Transport(delay: const Duration(milliseconds: 50));
      final config = AppConfig.parse(
        'https://api.example.test',
        sentryDsn: 'https://public@sentry.example.test/1',
      );
      // As SyncService calls it: a void callback, the future dropped.
      // ignore: prefer_function_declarations_over_variables
      void Function(Object error, StackTrace stack) onError = (e, s) =>
          ErrorReporting.report(e, s);

      await ErrorReporting.runBackground(config, () async {
        onError(TypeError(), StackTrace.current);
      }, transport: transport);

      expect(transport.events, hasLength(1));
      expect(
        transport.events.single['tags'],
        containsPair('background', 'true'),
      );
    });
  });
}
