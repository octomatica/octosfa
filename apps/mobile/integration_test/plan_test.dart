// Integration test of task 3.7 on a device or emulator against the API in containers
// (integration_test/stack.sh): the plan comes with the first sync, «My day» shows today's planned
// visit, it starts with the form only the plan allows and reaches the server (S3-2). The server
// links it to the plan itself (Г1); the API tests check the link.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/plan_test.dart --dart-define-from-file=integration_test/stack.json
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:sfa/app/app.dart';
import 'package:sfa/app/dependencies.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/visit/visit_context.dart' show localDate;

import '../test/helpers/field_harness.dart';
import '../test/helpers/still_octopus.dart';

const planWorker = String.fromEnvironment('E2E_PLAN_EMAIL');
const password = String.fromEnvironment('E2E_PASSWORD');
const planOutletId = String.fromEnvironment('E2E_PLAN_OUTLET_ID');

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  setUp(stillOctopus); // the sign-in octopus never lets pumpAndSettle settle

  late Directory shots;
  AppDependencies? running;

  /// Pumps frames in real time until [finder] finds something.
  Future<void> pumpUntil(
    WidgetTester tester,
    Finder finder, {
    Duration timeout = const Duration(seconds: 30),
  }) async {
    final deadline = DateTime.now().add(timeout);
    while (finder.evaluate().isEmpty) {
      if (DateTime.now().isAfter(deadline)) {
        fail('timed out waiting for $finder');
      }
      await Future<void>.delayed(const Duration(milliseconds: 100));
      await tester.pump();
    }
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await pumpUntil(tester, find.byKey(Key(key)));
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  setUp(() async {
    expect(
      [planWorker, password, planOutletId],
      everyElement(isNotEmpty),
      reason: 'run with --dart-define-from-file=integration_test/stack.json',
    );
    // A fresh install: no secrets, no database, no photos.
    await const FlutterSecureStorage().deleteAll();
    final dir = await getApplicationSupportDirectory();
    for (final e in dir.listSync()) {
      if (e.path.contains('sfa.db') || e.path.endsWith('/photos')) {
        e.deleteSync(recursive: true);
      }
    }
    shots = Directory.systemTemp.createTempSync('sfa_shots');
  });

  tearDown(() async {
    await running?.dispose();
    running = null;
    shots.deleteSync(recursive: true);
  });

  testWidgets('S3-2: a planned visit from «My day» to the server', (
    tester,
  ) async {
    await unmount(tester);
    running = await AppDependencies.create(
      AppConfig.fromEnvironment(),
      location: FakeLocation(),
      camera: FakeCamera(shots),
    );
    await tester.pumpWidget(
      SfaApp(auth: running!.auth, work: running!.work, sync: running!.sync),
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('login.email')), planWorker);
    await tester.enterText(find.byKey(const Key('login.password')), password);
    await tester.tap(find.byKey(const Key('login.submit')));
    await pumpUntil(tester, find.byKey(const Key('project.name')));

    // The first sync brings the outlet of the plan, the window of the plan and the config.
    await pumpUntil(tester, find.text('Plan Shop'));
    expect(find.text('Plan for today · 0 of 1 done'), findsOneWidget);
    final db = running!.database;
    final today = localDate(DateTime.now(), 'Europe/Warsaw');
    final plans = await db.select(db.visitPlans).get();
    expect(plans.map((p) => p.date), contains(today));
    expect(plans.every((p) => p.outletId == planOutletId), isTrue);

    // The form of the plan is not allowed outside it: only the plan offers it.
    await tester.tap(find.text('Plan Shop'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('outlet.planned')), findsOneWidget);
    await tapKey(tester, 'outlet.start.plan_visit');
    await tapKey(tester, 'block.plan_main');
    await tester.tap(find.byKey(const Key('answer.yes')).first);
    await tester.pumpAndSettle();
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tapKey(tester, 'visit.finish');
    await tapKey(tester, 'confirm.finish');
    await pumpUntil(tester, find.byKey(const Key('tab.day')));

    final deadline = DateTime.now().add(const Duration(seconds: 30));
    while ((await db.select(db.visits).getSingle()).status !=
        VisitStatus.accepted) {
      if (DateTime.now().isAfter(deadline)) {
        fail('the visit did not reach the server');
      }
      await Future<void>.delayed(const Duration(milliseconds: 200));
      await tester.pump();
    }
    await pumpUntil(tester, find.text('Plan for today · 1 of 1 done'));
    expect(find.text('Done'), findsOneWidget);
    await unmount(tester);
  });
}
