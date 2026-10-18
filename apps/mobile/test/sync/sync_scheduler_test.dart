import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/background/background_tasks.dart';
import 'package:sfa/sync/process_ports.dart';
import 'package:sfa/sync/sync_scheduler.dart';

import '../helpers/fake_ports.dart';

class _FakeTasks implements BackgroundTasks {
  int scheduled = 0;
  Object? fails;

  @override
  Future<void> scheduleUpload() async {
    final error = fails;
    if (error != null) throw error;
    scheduled++;
  }
}

void main() {
  late List<String> calls;
  late SyncScheduler scheduler;

  Future<void> runner({bool upOnly = false, bool manual = false}) async {
    calls.add(manual ? 'manual' : (upOnly ? 'up' : 'auto'));
  }

  setUp(() {
    calls = [];
    scheduler = SyncScheduler(runner, period: const Duration(minutes: 15));
  });

  testWidgets('syncs on start and every 15 minutes in the foreground', (
    tester,
  ) async {
    scheduler.start();
    expect(calls, ['auto']);
    await tester.pump(const Duration(minutes: 15));
    await tester.pump(const Duration(minutes: 15));
    expect(calls, ['auto', 'auto', 'auto']);
    scheduler.stop();
  });

  testWidgets('no timer in the background; a return syncs and restarts it', (
    tester,
  ) async {
    scheduler.start();
    scheduler.didChangeAppLifecycleState(AppLifecycleState.paused);
    await tester.pump(const Duration(hours: 1));
    expect(calls, ['auto']);

    scheduler.didChangeAppLifecycleState(AppLifecycleState.inactive);
    scheduler.didChangeAppLifecycleState(AppLifecycleState.resumed);
    expect(calls, ['auto', 'auto']);
    await tester.pump(const Duration(minutes: 15));
    expect(calls, ['auto', 'auto', 'auto']);
    scheduler.stop();
  });

  testWidgets('a finished visit sends only up; pull to refresh is manual', (
    tester,
  ) async {
    await scheduler.visitCompleted();
    await scheduler.manual();
    expect(calls, ['up', 'manual']);
  });

  testWidgets('after stop nothing fires; start twice is one timer', (
    tester,
  ) async {
    scheduler.start();
    scheduler.start();
    await tester.pump(const Duration(minutes: 15));
    expect(calls, ['auto', 'auto']);
    scheduler.stop();
    scheduler.didChangeAppLifecycleState(AppLifecycleState.resumed);
    await tester.pump(const Duration(hours: 1));
    expect(calls, ['auto', 'auto']);
  });

  group('background (ADR-0022)', () {
    late _FakeTasks tasks;
    late FakePorts ports;
    late bool settled;
    late List<Object> errors;

    setUp(() {
      TestWidgetsFlutterBinding.ensureInitialized();
      tasks = _FakeTasks();
      ports = FakePorts();
      settled = false;
      errors = [];
      scheduler = SyncScheduler(
        runner,
        background: BackgroundHooks(
          tasks: tasks,
          settled: () async => settled,
          ports: ports,
          onError: (error, _) => errors.add(error),
        ),
      );
    });

    tearDown(() => scheduler.stop());

    test(
      'going to the background with something to send schedules the upload',
      () async {
        scheduler.start();
        scheduler.didChangeAppLifecycleState(AppLifecycleState.paused);
        await pumpEventQueue();
        expect(tasks.scheduled, 1);

        settled = true;
        scheduler.didChangeAppLifecycleState(AppLifecycleState.resumed);
        scheduler.didChangeAppLifecycleState(AppLifecycleState.hidden);
        await pumpEventQueue();
        expect(tasks.scheduled, 1);
      },
    );

    test('a failure to schedule is reported, the app goes on', () async {
      tasks.fails = StateError('no plugin');
      scheduler.start();
      scheduler.didChangeAppLifecycleState(AppLifecycleState.paused);
      await pumpEventQueue();
      expect(errors.single, isA<StateError>());
    });

    test(
      'while running, a background task has the app send the outbox',
      () async {
        scheduler.start();
        await pumpEventQueue();
        calls.clear();
        settled = true;

        expect(await callPort(ports, appSyncPort, 'upload'), isTrue);
        expect(calls, ['up']);

        scheduler.stop();
        await pumpEventQueue();
        expect(
          await callPort(ports, appSyncPort, 'upload'),
          isA<PortUnavailable>(),
        );
      },
    );
  });
}
