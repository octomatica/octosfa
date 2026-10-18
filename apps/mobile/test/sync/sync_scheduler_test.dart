import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/sync/sync_scheduler.dart';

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
}
