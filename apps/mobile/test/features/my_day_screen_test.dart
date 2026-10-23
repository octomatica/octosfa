import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart' show GeoPoint;
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';

const outletC = '55555555-5555-4555-8555-555555555555';

/// Widget tests of task 3.7 (S3-2, S3-3): «My day» by the plan and the start of a visit with the
/// geofence warning.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeLocation location;
  late FieldWork work;
  late DateTime now;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    now = DateTime(2026, 10, 18, 11, 30);
    dir = Directory.systemTemp.createTempSync('sfa_my_day_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'f7' * 32);
    location = FakeLocation();
    work = fieldWork(
      db,
      dir,
      location: location,
      camera: FakeCamera(dir),
      clock: () => now,
    );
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

  Future<void> plan(String id, String outlet, {int? position, String? date}) =>
      db
          .into(db.visitPlans)
          .insert(
            VisitPlansCompanion.insert(
              id: id,
              userId: const Value(userId),
              outletId: outlet,
              date: date ?? '2026-10-18',
              position: Value(position),
            ),
          );

  /// The slice 1 config with `slice1_visit` only; [gps] goes into the template.
  String config({bool unplanned = true, Map<String, Object?>? gps}) {
    final json = jsonDecode(
      slice1Config(unplanned: unplanned, templates: ['slice1_visit']),
    ) as Map<String, Object?>;
    if (gps != null) {
      ((json['templates']! as List).first as Map<String, Object?>)['gps'] = gps;
    }
    return jsonEncode(json);
  }

  Future<String> status(WidgetTester tester, String plan) async =>
      tester.widget<Text>(find.byKey(Key('day.plan.$plan.status'))).data!;

  testScreens('S3-2: today\'s plan in order with statuses; a planned outlet '
      'starts a form not allowed outside the plan', (tester) async {
    await seedField(
      db,
      config: config(unplanned: false),
      outlets: const [
        (outletA, 'Corner Shop'),
        (outletB, 'Big Market'),
        (outletC, 'Kiosk'),
      ],
    );
    await plan('plan-b', outletB, position: 1);
    await plan('plan-a', outletA, position: 2);
    await plan('plan-tomorrow', outletC, date: '2026-10-19');
    await show(tester);

    expect(find.text('Plan for today · 0 of 2 done'), findsOneWidget);
    final rows = tester
        .widgetList<Card>(find.byType(Card))
        .map((c) => (c.key! as ValueKey<String>).value)
        .toList();
    expect(rows, ['day.plan.plan-b', 'day.plan.plan-a']);
    expect(await status(tester, 'plan-a'), 'Not started');
    expect(find.text('Kiosk'), findsNothing);

    await tapKey(tester, 'day.plan.plan-a');
    expect(find.byKey(const Key('outlet.planned')), findsOneWidget);
    await tapKey(tester, 'outlet.start.slice1_visit');
    final visit = await db.select(db.visits).getSingle();
    expect(visit.outletId, outletA);
    await tester.pageBack();
    await tester.pumpAndSettle();

    expect(find.byKey(Key('day.draft.${visit.id}')), findsOneWidget);
    expect(await status(tester, 'plan-a'), 'In progress');

    await work.visits.complete(visit.id, finishedAt: now);
    await tester.pumpAndSettle();
    expect(await status(tester, 'plan-a'), 'Done');
    expect(find.text('Plan for today · 1 of 2 done'), findsOneWidget);
    expect(find.textContaining('Waiting for upload'), findsOneWidget);

    // «Outlets» offers no form outside the plan, but the planned outlet keeps it (Г1).
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletC');
    expect(find.byKey(const Key('outlet.no_template')), findsOneWidget);
    expect(find.byKey(const Key('outlet.planned')), findsNothing);
  });

  testScreens('a visit outside the plan is listed apart', (tester) async {
    await seedField(db, config: config());
    await plan('plan-b', outletB);
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.slice1_visit');
    final visit = await db.select(db.visits).getSingle();
    await tester.pageBack();
    await tester.pumpAndSettle();
    await work.visits.complete(visit.id, finishedAt: now);
    await tapKey(tester, 'tab.day');

    expect(find.byKey(const Key('day.other')), findsOneWidget);
    expect(find.byKey(Key('day.visit.${visit.id}')), findsOneWidget);
    expect(await status(tester, 'plan-b'), 'Not started');
  });

  group('S3-3: the geofence at the start', () {
    Future<void> seedFar(double metres) async {
      await seedField(db, config: config(gps: {'required': true}));
      // The phone is at 52.23 N 21.01 E (FakeLocation); the outlet [metres] to the north.
      await (db.update(db.outlets)..where((o) => o.id.equals(outletA))).write(
        OutletsCompanion(
          latitude: Value(52.23 + metres / 111195.08),
          longitude: const Value(21.01),
          geofenceRadiusM: const Value(100),
        ),
      );
    }

    testScreens('outside: a warning; «Not now» starts nothing, «Start anyway» '
        'starts with the coordinates', (tester) async {
      await seedFar(300);
      await show(tester);
      await tapKey(tester, 'tab.outlets');
      await tapKey(tester, 'outlet.$outletA');
      await tapKey(tester, 'outlet.start.slice1_visit');

      expect(find.text('You are 300 m from the outlet'), findsOneWidget);
      expect(find.textContaining('within 100 m'), findsOneWidget);
      await tapKey(tester, 'outlet.outside_cancel');
      expect(await db.select(db.visits).get(), isEmpty);
      expect(
        find.byKey(const Key('outlet.start.slice1_visit')),
        findsOneWidget,
      );

      await tapKey(tester, 'outlet.start.slice1_visit');
      await tapKey(tester, 'outlet.start_anyway');
      final visit = await db.select(db.visits).getSingle();
      expect((visit.startLatitude, visit.startLongitude), (52.23, 21.01));
      expect(find.text('Corner Shop'), findsOneWidget);
    });

    testScreens('inside: no warning', (tester) async {
      await seedFar(80);
      await show(tester);
      await tapKey(tester, 'tab.outlets');
      await tapKey(tester, 'outlet.$outletA');
      await tapKey(tester, 'outlet.start.slice1_visit');

      expect(find.byKey(const Key('outlet.outside')), findsNothing);
      expect(await db.select(db.visits).get(), hasLength(1));
    });

    testScreens('GPS silent for 10 s: the visit starts without coordinates', (
      tester,
    ) async {
      await seedFar(300);
      location.fix = null;
      await show(tester);
      await tapKey(tester, 'tab.outlets');
      await tapKey(tester, 'outlet.$outletA');
      await tester.tap(find.byKey(const Key('outlet.start.slice1_visit')));
      await tester.pump();
      expect(find.text('Getting location…'), findsOneWidget);
      await tester.pump(const Duration(seconds: 11));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('outlet.outside')), findsNothing);
      expect(find.byKey(const Key('visit.no_location')), findsOneWidget);
      expect((await db.select(db.visits).getSingle()).startLatitude, isNull);
    });

    testScreens('a distance over a kilometre is in kilometres', (tester) async {
      await seedFar(2400);
      location.fix = const GeoPoint(52.23, 21.01, 5);
      await show(tester);
      await tapKey(tester, 'tab.outlets');
      await tapKey(tester, 'outlet.$outletA');
      await tapKey(tester, 'outlet.start.slice1_visit');

      expect(find.text('You are 2.4 km from the outlet'), findsOneWidget);
    });
  });
}
