import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/closing.dart';
import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/fake_monotonic.dart';
import '../helpers/field_harness.dart';

/// Widget tests of task 3.11 (S3-4, S3-5, ADR-0047): «Cancel visit» with a reason, «Edit» within
/// the window, read-only after it.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late FakeMonotonic monotonic;
  late DateTime now;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    // 11:30 in Warsaw.
    now = DateTime.utc(2026, 10, 18, 9, 30);
    dir = Directory.systemTemp.createTempSync('sfa_visit_closing_screen');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'f9' * 32);
    monotonic = FakeMonotonic();
    work = fieldWork(
      db,
      dir,
      camera: FakeCamera(dir),
      clock: () => now,
      visits: VisitStore(db, clock: () => now, monotonic: monotonic),
    );
    await seedField(db, config: quickConfig());
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: HomeScreen(session: session, work: work),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  Future<void> plan() => db
      .into(db.visitPlans)
      .insert(
        VisitPlansCompanion.insert(
          id: 'plan-a',
          userId: const Value(userId),
          outletId: outletA,
          date: '2026-10-18',
          position: const Value(1),
        ),
      );

  Future<VisitRow> onlyVisit() => db.select(db.visits).getSingle();

  /// Starts a visit at the planned outlet A from «My day».
  Future<void> startPlanned(WidgetTester tester) async {
    await tapKey(tester, 'day.plan.plan-a');
    await tapKey(tester, 'outlet.start.quick');
    expect(find.byKey(const Key('visit.blocks')), findsOneWidget);
  }

  /// Answers and finishes the open visit.
  Future<void> answerAndFinish(
    WidgetTester tester, {
    String answer = 'yes',
  }) async {
    await tapKey(tester, 'block.main');
    await tester.tap(find.byKey(Key('answer.$answer')).first);
    await tester.pumpAndSettle();
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tapKey(tester, 'visit.finish');
    await tapKey(tester, 'confirm.finish');
  }

  testScreens('S3-4: «Cancel visit» asks for a reason of the project, deletes '
      'the photos and marks the planned visit cancelled; the outlet starts a '
      'new one', (tester) async {
    await seedSettings(db);
    await plan();
    await show(tester);
    await startPlanned(tester);
    final shot = File('${dir.path}/shot.jpg')..writeAsBytesSync(testJpeg());
    final draft = await onlyVisit();
    await tester.runAsync(
      () => work.visits.attachPhoto(
        id: 'ph-1',
        visitId: draft.id,
        questionKey: 'shelf',
        filePath: shot.path,
        takenAt: now,
      ),
    );

    await tapKey(tester, 'visit.menu');
    await tapKey(tester, 'visit.cancel');
    expect(find.byKey(const Key('cancel.sheet')), findsOneWidget);
    // Active reasons only; nothing is cancelled before one is chosen.
    expect(find.byKey(const Key('cancel.reason.no_access')), findsOneWidget);
    expect(find.byKey(const Key('cancel.reason.old_reason')), findsNothing);
    expect(
      tester
          .widget<FilledButton>(find.byKey(const Key('cancel.confirm')))
          .onPressed,
      isNull,
    );
    await tapKey(tester, 'cancel.reason.outlet_closed');
    await tester.enterText(
      find.byKey(const Key('cancel.comment')),
      'Closed for inventory',
    );
    await tapKey(tester, 'cancel.confirm');

    expect(find.byKey(const Key('visit.blocks')), findsNothing);
    final visit = await onlyVisit();
    expect(visit.cancelReason, 'outlet_closed');
    expect(visit.cancelComment, 'Closed for inventory');
    expect(shot.existsSync(), isFalse);
    expect(find.text('Plan for today · 1 of 1 done'), findsOneWidget);
    expect(
      tester.widget<Text>(find.byKey(const Key('day.plan.plan-a.status'))).data,
      'Cancelled',
    );
    expect(find.textContaining('Outlet closed'), findsOneWidget);
    expect(find.byKey(const Key('day.continue')), findsNothing);

    // The outlet starts a new visit (S3-4).
    await tapKey(tester, 'day.plan.plan-a');
    expect(find.byKey(const Key('outlet.start.quick')), findsOneWidget);
    expect(find.byKey(const Key('outlet.continue')), findsNothing);
  });

  testScreens('«Keep the visit» changes nothing; without reasons on the phone '
      'the visit cannot be cancelled yet', (tester) async {
    await plan();
    await show(tester);
    await startPlanned(tester);

    await tapKey(tester, 'visit.menu');
    await tapKey(tester, 'visit.cancel');
    expect(find.byKey(const Key('cancel.no_reasons')), findsOneWidget);
    expect(
      tester
          .widget<FilledButton>(find.byKey(const Key('cancel.confirm')))
          .onPressed,
      isNull,
    );
    await tapKey(tester, 'cancel.keep');

    expect(find.byKey(const Key('visit.blocks')), findsOneWidget);
    expect((await onlyVisit()).status, VisitStatus.draft);
  });

  testScreens('S3-5: a finished visit opens from «My day»; «Edit» within the '
      'window sends a correction', (tester) async {
    await seedSettings(db);
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.quick');
    await answerAndFinish(tester);
    await tapKey(tester, 'tab.day');
    final id = (await onlyVisit()).id;

    await tapKey(tester, 'day.visit.$id');
    expect(find.byKey(const Key('visit.closed')), findsOneWidget);
    expect(find.text('You can correct it until 00:00.'), findsNothing);
    expect(find.byKey(const Key('visit.edit_until')), findsOneWidget);
    expect(find.byKey(const Key('visit.finish')), findsNothing);
    expect(find.byKey(const Key('visit.menu')), findsNothing);

    await tapKey(tester, 'visit.edit');
    expect(find.byKey(const Key('visit.correcting')), findsOneWidget);
    // A correction is finished again, not cancelled.
    expect(find.byKey(const Key('visit.menu')), findsNothing);
    await answerAndFinish(tester, answer: 'no');

    final visit = await onlyVisit();
    expect((visit.status, visit.revision), (VisitStatus.completed, 2));
    expect(visit.correctedAt, isNotNull);
    expect(find.byKey(const Key('visit.blocks')), findsNothing);
  });

  testScreens('the window closing while the visit is open: «Edit visit» says '
      'so and goes', (tester) async {
    await seedSettings(db);
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.quick');
    await answerAndFinish(tester);
    await tapKey(tester, 'tab.day');
    await tapKey(tester, 'day.visit.${(await onlyVisit()).id}');
    expect(find.byKey(const Key('visit.edit')), findsOneWidget);

    // Midnight in Warsaw passes before the screen learns of it.
    now = DateTime.utc(2026, 10, 18, 22, 0, 1);
    await tapKey(tester, 'visit.edit');

    expect(
      find.text('The time to correct this visit is over.'),
      findsOneWidget,
    );
    expect(find.byKey(const Key('visit.edit')), findsNothing);
    expect(find.byKey(const Key('visit.read_only')), findsOneWidget);
    expect((await onlyVisit()).revision, 1);
  });

  testScreens('…and at the end of the window the screen drops «Edit visit» '
      'by itself', (tester) async {
    await seedSettings(db);
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.quick');
    await answerAndFinish(tester);
    await tapKey(tester, 'tab.day');
    await tapKey(tester, 'day.visit.${(await onlyVisit()).id}');

    now = DateTime.utc(2026, 10, 18, 22, 0, 0, 1);
    await tester.pump(const Duration(hours: 13));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('visit.edit')), findsNothing);
    expect(find.byKey(const Key('visit.read_only')), findsOneWidget);
  });

  testScreens('S3-5: after the window the visit is read-only: no «Edit», no '
      'answer changes, no new photos', (tester) async {
    await seedSettings(db);
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.quick');
    await answerAndFinish(tester);
    await tapKey(tester, 'tab.day');
    final id = (await onlyVisit()).id;
    // The next day.
    now = now.add(const Duration(days: 1));

    await tapKey(tester, 'day.visit.$id');
    expect(find.byKey(const Key('visit.read_only')), findsOneWidget);
    expect(find.byKey(const Key('visit.edit')), findsNothing);
    await tapKey(tester, 'block.main');
    expect(find.byKey(const Key('photo.add.shelf')), findsNothing);
    // The field ignores taps: the tap does not reach it.
    await tester.tap(
      find.byKey(const Key('answer.no')).first,
      warnIfMissed: false,
    );
    await tester.pumpAndSettle();

    final answer = await db.select(db.answers).getSingle();
    expect(answer.value, 'true');
    expect((await onlyVisit()).revision, 1);
  });

  testScreens('S3-5, Г5: after midnight yesterday\'s visit stays on «My day» '
      'while its edit window is open and opens with «Edit»', (tester) async {
    await seedSettings(db, editWindowHours: 2);
    // A zone the app does not know: the window counts in the phone's own, whatever it is on the
    // machine running the test.
    await (db.update(db.outlets)..where((o) => o.id.equals(outletA))).write(
      const OutletsCompanion(timezone: Value('Phone/Local')),
    );
    now = DateTime(2026, 10, 18, 15).toUtc();
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.quick');
    await answerAndFinish(tester);
    final id = (await onlyVisit()).id;

    // 01:00 the next day, the window is open until 02:00.
    now = DateTime(2026, 10, 19, 1).toUtc();
    await tester.pumpWidget(const SizedBox());
    await show(tester);
    expect(find.byKey(const Key('day.correctable')), findsOneWidget);
    await tapKey(tester, 'day.visit.$id');
    expect(find.byKey(const Key('visit.edit_until')), findsOneWidget);
    await tapKey(tester, 'visit.edit');
    expect(find.byKey(const Key('visit.correcting')), findsOneWidget);
    expect((await onlyVisit()).revision, 2);
  });

  testScreens('after the edit window yesterday\'s visit leaves «My day»', (
    tester,
  ) async {
    await seedSettings(db, editWindowHours: 2);
    await (db.update(db.outlets)..where((o) => o.id.equals(outletA))).write(
      const OutletsCompanion(timezone: Value('Phone/Local')),
    );
    now = DateTime(2026, 10, 18, 15).toUtc();
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.quick');
    await answerAndFinish(tester);
    final id = (await onlyVisit()).id;

    now = DateTime(2026, 10, 19, 2, 30).toUtc();
    await tester.pumpWidget(const SizedBox());
    await show(tester);
    expect(find.byKey(const Key('day.correctable')), findsNothing);
    expect(find.byKey(Key('day.visit.$id')), findsNothing);
  });

  testScreens(
    'a cancelled visit outside the plan shows its reason and does not '
    'open',
    (tester) async {
      await seedSettings(db);
      await show(tester);
      await tapKey(tester, 'tab.outlets');
      await tapKey(tester, 'outlet.$outletA');
      await tapKey(tester, 'outlet.start.quick');
      await tapKey(tester, 'visit.menu');
      await tapKey(tester, 'visit.cancel');
      await tapKey(tester, 'cancel.reason.no_access');
      await tapKey(tester, 'cancel.confirm');
      await tapKey(tester, 'tab.day');
      final id = (await onlyVisit()).id;

      expect(find.text('Cancelled'), findsOneWidget);
      expect(find.textContaining('No access'), findsOneWidget);
      await tapKey(tester, 'day.visit.$id');
      expect(find.byKey(const Key('visit.blocks')), findsNothing);
    },
  );
}
