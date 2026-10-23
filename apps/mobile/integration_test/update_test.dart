// Integration test of task 7.8 on a device or emulator against the API in a container
// (integration_test/stack.sh): the stand has release 1.0.0 released, the app here says it is 0.9.0,
// so every answer carries `X-Latest-App-Version: 1.0.0` above it. Scenario S7-6 (ADR-0069 p. 6,
// В11): a strip on «My day» that does not stop the work and, once closed, does not come back for
// the same version.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/update_test.dart --dart-define-from-file=integration_test/stack.json
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:sfa/app/app.dart';
import 'package:sfa/app/dependencies.dart';
import 'package:sfa/config/app_config.dart';

import '../test/helpers/field_harness.dart';
import '../test/helpers/still_octopus.dart';

const fieldWorker = String.fromEnvironment('E2E_FIELD_EMAIL');
const password = String.fromEnvironment('E2E_PASSWORD');
const outletId = String.fromEnvironment('E2E_OUTLET_ID');

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  setUp(stillOctopus); // the sign-in octopus never lets pumpAndSettle settle

  AppDependencies? running;
  const banner = Key('update.available');

  /// Pumps frames in real time until [finder] finds something.
  Future<void> pumpUntil(WidgetTester tester, Finder finder) async {
    final deadline = DateTime.now().add(const Duration(seconds: 30));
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

  /// Starts the app of version 0.9.0 as from the launcher.
  Future<void> launch(WidgetTester tester) async {
    await unmount(tester);
    await running?.dispose();
    running = await AppDependencies.create(
      AppConfig.fromEnvironment(),
      appVersion: '0.9.0+1',
    );
    await tester.pumpWidget(
      SfaApp(auth: running!.auth, work: running!.work, sync: running!.sync),
    );
    await tester.pumpAndSettle();
  }

  setUp(() async {
    expect(
      [fieldWorker, password, outletId],
      everyElement(isNotEmpty),
      reason: 'run with --dart-define-from-file=integration_test/stack.json',
    );
    await running?.dispose();
    running = null;
    // A fresh install: no secrets, no database.
    await const FlutterSecureStorage().deleteAll();
    final dir = await getApplicationSupportDirectory();
    for (final e in dir.listSync()) {
      if (e.path.contains('sfa.db')) e.deleteSync(recursive: true);
    }
  });

  tearDown(() async {
    await running?.dispose();
    running = null;
  });

  testWidgets(
    'S7-6: an older app shows «Update available», works on, and closing it lasts',
    (tester) async {
      await launch(tester);
      await tester.enterText(find.byKey(const Key('login.email')), fieldWorker);
      await tester.enterText(find.byKey(const Key('login.password')), password);
      await tester.tap(find.byKey(const Key('login.submit')));
      await pumpUntil(tester, find.byKey(const Key('project.name')));

      // The first sync tells the latest version.
      await pumpUntil(tester, find.byKey(banner));
      expect(find.text('Update available · 1.0.0'), findsOneWidget);

      // Nothing is blocked: the outlet still starts a visit.
      await tapKey(tester, 'tab.outlets');
      expect(find.byKey(banner), findsNothing);
      await tapKey(tester, 'outlet.$outletId');
      await pumpUntil(
        tester,
        find.byKey(const Key('outlet.start.slice1_visit')),
      );
      expect(find.byKey(const Key('outlet.update_required')), findsNothing);
      // The outlet card is a bottom sheet: closed as by a tap outside it.
      Navigator.of(
        tester.element(find.byKey(const Key('outlet.start.slice1_visit'))),
      ).pop();
      await tester.pumpAndSettle();

      await tapKey(tester, 'tab.day');
      await tapKey(tester, 'update.available.dismiss');
      expect(find.byKey(banner), findsNothing);

      // Opened again and synced: the same version is not offered again.
      await launch(tester);
      await pumpUntil(tester, find.byKey(const Key('project.name')));
      await running!.sync.sync();
      await tester.pumpAndSettle();
      expect(find.byKey(banner), findsNothing);
      await unmount(tester);
    },
  );
}
