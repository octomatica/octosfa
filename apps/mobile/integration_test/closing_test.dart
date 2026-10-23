// Integration test of task 3.11 on a device or emulator against the API and MinIO in containers
// (integration_test/stack.sh): a visit cancelled with a reason reaches the server as a header
// without answers and photos (S3-4), and a finished visit corrected the same day reaches it as
// revision 2 with a new answer and a new photo (S3-5). The server accepting them is what the app
// records: 201/200 make the visit «accepted», a 409/422 would make it «rejected». The API tests
// check what the server stores.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/closing_test.dart --dart-define-from-file=integration_test/stack.json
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
import 'package:sfa/features/visit/visit_context.dart' show loadTimeZones;
import 'package:timezone/timezone.dart' as tz;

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

  /// Waits, pumping frames, until the outlet's midnight is more than 15 minutes away: the visit and
  /// its correction must fall on one day at the outlet, whatever `edit_window_hours` the stand has.
  Future<void> clearOfMidnight(WidgetTester tester, String timezone) async {
    loadTimeZones();
    final zone = tz.getLocation(timezone);
    final now = tz.TZDateTime.now(zone);
    final left = tz.TZDateTime(
      zone,
      now.year,
      now.month,
      now.day + 1,
    ).difference(now);
    if (left > const Duration(minutes: 15)) return;
    final until = DateTime.now().add(left + const Duration(minutes: 1));
    while (DateTime.now().isBefore(until)) {
      await Future<void>.delayed(const Duration(seconds: 1));
      await tester.pump();
    }
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await pumpUntil(tester, find.byKey(Key(key)));
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  Future<void> takePhoto(WidgetTester tester, String question) async {
    final before = find.bySemanticsLabel(RegExp('^Photo, ')).evaluate().length;
    await tapKey(tester, 'photo.add.$question');
    await tapKey(tester, 'camera.shutter');
    await tapKey(tester, 'camera.done');
    await tapKey(tester, 'camera.close');
    final deadline = DateTime.now().add(const Duration(seconds: 30));
    while (find.bySemanticsLabel(RegExp('^Photo, ')).evaluate().length <=
        before) {
      if (DateTime.now().isAfter(deadline)) fail('the photo was not saved');
      await Future<void>.delayed(const Duration(milliseconds: 100));
      await tester.pump();
    }
  }

  Future<void> back(WidgetTester tester) async {
    await tester.pageBack();
    await tester.pumpAndSettle();
  }

  /// Waits in real time until visit [id] is in [status] on the phone.
  Future<VisitRow> untilStatus(
    WidgetTester tester,
    String id,
    VisitStatus status, {
    int? revision,
  }) async {
    final db = running!.database;
    final deadline = DateTime.now().add(const Duration(seconds: 30));
    while (true) {
      final visit = await (db.select(
        db.visits,
      )..where((v) => v.id.equals(id))).getSingle();
      if (visit.status == status &&
          (revision == null || visit.revision == revision)) {
        return visit;
      }
      if (DateTime.now().isAfter(deadline)) {
        fail(
          'visit $id is ${visit.status.name} r${visit.revision} '
          '(${visit.rejection}), not ${status.name}',
        );
      }
      await Future<void>.delayed(const Duration(milliseconds: 200));
      await tester.pump();
    }
  }

  setUp(() async {
    expect(
      [fieldWorker, password, outletId],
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

  testWidgets('S3-4, S3-5: a cancelled visit and revision 2 of a finished one '
      'reach the server', (tester) async {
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
    await tester.enterText(find.byKey(const Key('login.email')), fieldWorker);
    await tester.enterText(find.byKey(const Key('login.password')), password);
    await tester.tap(find.byKey(const Key('login.submit')));
    await pumpUntil(tester, find.byKey(const Key('project.name')));
    final db = running!.database;

    // S3-4: a visit with two photos, cancelled with «Outlet closed» (a standard reason of every
    // project, delivered in the settings of the pull).
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletId');
    await tapKey(tester, 'outlet.start.slice1_visit');
    await pumpUntil(tester, find.byKey(const Key('visit.blocks')));
    await tapKey(tester, 'block.before');
    await takePhoto(tester, 'shelf_photo_before');
    await takePhoto(tester, 'shelf_photo_before');
    await back(tester);
    final files = [
      for (final p in await db.select(db.photos).get()) File(p.filePath),
    ];
    expect(files, hasLength(2));
    await tapKey(tester, 'visit.menu');
    await tapKey(tester, 'visit.cancel');
    await tapKey(tester, 'cancel.reason.outlet_closed');
    await tapKey(tester, 'cancel.confirm');
    await pumpUntil(tester, find.byKey(const Key('tab.day')));

    final cancelled = (await db.select(db.visits).getSingle()).id;
    final sentCancel = await untilStatus(
      tester,
      cancelled,
      VisitStatus.accepted,
    );
    expect(sentCancel.cancelReason, 'outlet_closed');
    expect(await db.select(db.photos).get(), isEmpty);
    expect(files.any((f) => f.existsSync()), isFalse);
    await tapKey(tester, 'tab.day');
    await pumpUntil(tester, find.text('Cancelled'));

    // The outlet starts a new visit (S3-4); it is finished and sent.
    final outlet = await (db.select(
      db.outlets,
    )..where((o) => o.id.equals(outletId))).getSingle();
    await clearOfMidnight(tester, outlet.timezone);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletId');
    await tapKey(tester, 'outlet.start.slice1_visit');
    await pumpUntil(tester, find.byKey(const Key('visit.blocks')));
    final visit = (await (db.select(
      db.visits,
    )..where((v) => v.status.equalsValue(VisitStatus.draft))).getSingle()).id;
    await tapKey(tester, 'block.before');
    await takePhoto(tester, 'shelf_photo_before');
    await back(tester);
    await tapKey(tester, 'block.checks');
    await tester.tap(find.byKey(const Key('answer.yes')).first);
    await tester.pumpAndSettle();
    await back(tester);
    await tapKey(tester, 'block.after');
    await takePhoto(tester, 'shelf_photo_after');
    await back(tester);
    await tapKey(tester, 'visit.finish');
    await tapKey(tester, 'confirm.finish');
    await pumpUntil(tester, find.byKey(const Key('tab.day')));
    final first = await untilStatus(tester, visit, VisitStatus.accepted);
    expect(first.revision, 1);
    expect(first.durationMs, isNotNull);

    // S3-5: «Edit» the same day, change an answer, add a photo, finish again.
    await tapKey(tester, 'tab.day');
    await tapKey(tester, 'day.visit.$visit');
    await pumpUntil(tester, find.byKey(const Key('visit.edit_until')));
    await tapKey(tester, 'visit.edit');
    await pumpUntil(tester, find.byKey(const Key('visit.correcting')));
    await tapKey(tester, 'block.checks');
    await tester.tap(find.byKey(const Key('answer.no')).first);
    await tester.pumpAndSettle();
    await back(tester);
    await tapKey(tester, 'block.after');
    await takePhoto(tester, 'shelf_photo_after');
    await back(tester);
    await tapKey(tester, 'visit.finish');
    await tapKey(tester, 'confirm.finish');
    await pumpUntil(tester, find.byKey(const Key('tab.day')));

    final corrected = await untilStatus(
      tester,
      visit,
      VisitStatus.accepted,
      revision: 2,
    );
    expect(corrected.correctedAt, isNotNull);
    expect(corrected.finishedAt, first.finishedAt);
    final deadline = DateTime.now().add(const Duration(seconds: 30));
    while (true) {
      final photos = await (db.select(
        db.photos,
      )..where((p) => p.visitId.equals(visit))).get();
      if (photos.length == 3 &&
          photos.every((p) => p.status == PhotoStatus.uploaded)) {
        break;
      }
      if (DateTime.now().isAfter(deadline)) {
        fail('the photo of the correction did not reach the server');
      }
      await Future<void>.delayed(const Duration(milliseconds: 200));
      await tester.pump();
    }
    expect(await db.select(db.outbox).get(), isEmpty);
    await unmount(tester);
  });
}
