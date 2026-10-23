// Integration test of task 1.9 on a device or emulator against the API and MinIO in containers
// (integration_test/stack.sh): the whole app, from the outlet list to the visit accepted by the
// server with its photos. Scenarios S1-1 (with network), S1-8 and the 1 s budget of opening a
// visit (RFC-4 principle 8). Location and camera are fakes: the emulator has neither a GPS fix
// nor a scene to shoot; the real ones are checked on phones (task 1.10).
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/visit_test.dart --dart-define-from-file=integration_test/stack.json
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

import '../test/helpers/field_harness.dart';
import '../test/helpers/still_octopus.dart';

const fieldWorker = String.fromEnvironment('E2E_FIELD_EMAIL');
const password = String.fromEnvironment('E2E_PASSWORD');
const outletId = String.fromEnvironment('E2E_OUTLET_ID');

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

  /// Starts the app as from the launcher, with fake location and camera.
  Future<void> launch(WidgetTester tester) async {
    await unmount(tester);
    await running?.dispose();
    running = await AppDependencies.create(
      AppConfig.fromEnvironment(),
      location: FakeLocation(),
      camera: FakeCamera(shots),
    );
    await tester.pumpWidget(
      SfaApp(auth: running!.auth, work: running!.work, sync: running!.sync),
    );
    await tester.pumpAndSettle();
  }

  Future<VisitRow> visit() =>
      running!.database.select(running!.database.visits).getSingle();

  setUp(() async {
    expect(
      [fieldWorker, password, outletId],
      everyElement(isNotEmpty),
      reason: 'run with --dart-define-from-file=integration_test/stack.json',
    );
    await running?.dispose();
    running = null;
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

  Future<void> takePhoto(WidgetTester tester, String question) async {
    await tapKey(tester, 'photo.add.$question');
    await tapKey(tester, 'camera.shutter');
    await tapKey(tester, 'camera.done');
    await tapKey(tester, 'camera.close');
    await pumpUntil(tester, find.bySemanticsLabel(RegExp('^Photo, ')));
  }

  testWidgets(
    'S1-1, S1-8: a visit from the outlet list to the server, through a restart',
    (tester) async {
      await launch(tester);
      await tester.enterText(find.byKey(const Key('login.email')), fieldWorker);
      await tester.enterText(find.byKey(const Key('login.password')), password);
      await tester.tap(find.byKey(const Key('login.submit')));
      await pumpUntil(tester, find.byKey(const Key('project.name')));

      // The first sync brings the outlet and the config.
      await tapKey(tester, 'tab.outlets');
      await tapKey(tester, 'outlet.$outletId');
      await tapKey(tester, 'outlet.start.slice1_visit');
      await pumpUntil(tester, find.byKey(const Key('visit.blocks')));

      await tapKey(tester, 'block.before');
      await takePhoto(tester, 'shelf_photo_before');
      await tester.pageBack();
      await tester.pumpAndSettle();

      // Killed and opened again: the visit is first on «My day», with its photo (S1-8).
      await launch(tester);
      await pumpUntil(tester, find.byKey(const Key('day.continue')));
      final watch = Stopwatch()..start();
      await tester.tap(find.byKey(const Key('day.continue')));
      await pumpUntil(tester, find.byKey(const Key('block.before')));
      watch.stop();
      // RFC-4 principle 8: opening a visit takes at most 1 s on a weak device (the CI emulator).
      expect(watch.elapsed, lessThan(const Duration(seconds: 1)));
      expect(find.text('1 of 1 required'), findsOneWidget);

      await tapKey(tester, 'block.checks');
      await tester.tap(find.byKey(const Key('answer.yes')).first);
      await tester.pumpAndSettle();
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tapKey(tester, 'block.after');
      await takePhoto(tester, 'shelf_photo_after');
      await tester.pageBack();
      await tester.pumpAndSettle();

      await tapKey(tester, 'visit.finish');
      await tapKey(tester, 'confirm.finish');
      await pumpUntil(tester, find.byKey(const Key('tab.day')));
      expect((await visit()).status, isNot(VisitStatus.draft));

      // «Visit finished» sends it at once: the server accepts the visit and both photos.
      final deadline = DateTime.now().add(const Duration(seconds: 30));
      while (true) {
        final photos = await running!.database
            .select(running!.database.photos)
            .get();
        final done =
            (await visit()).status == VisitStatus.accepted &&
            photos.length == 2 &&
            photos.every((p) => p.status == PhotoStatus.uploaded);
        if (done) break;
        if (DateTime.now().isAfter(deadline)) {
          fail('the visit did not reach the server');
        }
        await Future<void>.delayed(const Duration(milliseconds: 200));
        await tester.pump();
      }
      expect(
        await running!.database.select(running!.database.outbox).get(),
        isEmpty,
      );
      await tapKey(tester, 'tab.day');
      await pumpUntil(tester, find.text('Sent'));
      await unmount(tester);
    },
  );
}
