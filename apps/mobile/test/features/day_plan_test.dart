import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/visits.dart' show GeoPoint;
import 'package:sfa/features/home/day_plan.dart';
import 'package:sfa/features/visit/start_visit.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../helpers/field_harness.dart';
import '../helpers/sku_config.dart';

// Task 3.7, ADR-0045: statuses of the plan, the templates of a planned outlet, the geofence of the
// start.

OutletRow outletRow(
  String id, {
  String name = 'Shop',
  String timezone = 'Europe/Warsaw',
  double? latitude,
  double? longitude,
  int? radius,
  String? chain,
}) => OutletRow(
  id: id,
  own: true,
  externalCode: 'E-$id',
  name: name,
  chain: chain,
  latitude: latitude,
  longitude: longitude,
  geofenceRadiusM: radius,
  timezone: timezone,
  attributes: '{}',
  active: true,
);

PlannedVisitRow planRow(
  String id,
  String outletId,
  String date, {
  String? template,
  int? position,
}) => PlannedVisitRow(
  id: id,
  outletId: outletId,
  date: date,
  templateKey: template,
  position: position,
);

VisitSummary visitAt(
  String id,
  OutletRow outlet,
  DateTime startedAt, {
  VisitStatus status = VisitStatus.completed,
}) => VisitSummary(
  VisitRow(
    id: id,
    userId: 'u',
    projectId: 'p',
    outletId: outlet.id,
    configVersion: 1,
    templateKey: 'slice1_visit',
    revision: 1,
    status: status,
    startedAt: startedAt,
    finishedAt: status == VisitStatus.draft
        ? null
        : startedAt.add(const Duration(minutes: 20)),
  ),
  outlet,
);

CurrentConfig currentConfig(String document) =>
    CurrentConfig(1, parseVisitConfig(document));

void main() {
  group('planStatus (S3-2)', () {
    final o = outletRow('o');
    final at = DateTime.utc(2026, 10, 18, 8);
    VisitRow v(VisitStatus status, {bool cancelled = false}) {
      final row = visitAt('v', o, at, status: status).visit;
      return cancelled ? row.copyWith(cancelledAt: Value(at)) : row;
    }

    test('in progress wins, then finished whatever the upload, then '
        'cancelled, else not started', () {
      expect(planStatus(const []), PlanStatus.notStarted);
      expect(planStatus([v(VisitStatus.completed)]), PlanStatus.completed);
      expect(planStatus([v(VisitStatus.accepted)]), PlanStatus.completed);
      expect(planStatus([v(VisitStatus.rejected)]), PlanStatus.completed);
      expect(
        planStatus([v(VisitStatus.accepted), v(VisitStatus.draft)]),
        PlanStatus.inProgress,
      );
      // S3-4, В4: a cancelled visit does not fulfil the plan.
      expect(
        planStatus([v(VisitStatus.accepted, cancelled: true)]),
        PlanStatus.cancelled,
      );
      expect(
        planStatus([
          v(VisitStatus.accepted, cancelled: true),
          v(VisitStatus.completed),
        ]),
        PlanStatus.completed,
      );
      expect(
        planStatus([
          v(VisitStatus.completed, cancelled: true),
          v(VisitStatus.draft),
        ]),
        PlanStatus.inProgress,
      );
    });
  });

  group('myDay (ADR-0045)', () {
    // 10:00 in Warsaw, 17:00 in Tokyo, the next day nowhere yet.
    final now = DateTime.utc(2026, 10, 18, 8);
    final dayStart = DateTime.utc(2026, 10, 17, 22);
    final a = outletRow('a', name: 'Alpha');
    final b = outletRow('b', name: 'bravo');
    final c = outletRow('c', name: 'Charlie');
    final tokyo = outletRow('t', name: 'Tokyo', timezone: 'Asia/Tokyo');

    test('today\'s plan in order: position, then by name; a plan of another '
        'day or of another outlet\'s day is not today', () {
      final day = myDay(
        DayRows(
          [
            (planRow('p-c', 'c', '2026-10-18'), c),
            (planRow('p-b', 'b', '2026-10-18'), b),
            (planRow('p-a', 'a', '2026-10-18', position: 5), a),
            (planRow('p-old', 'a', '2026-10-17', position: 1), a),
            (planRow('p-t', 't', '2026-10-18', position: 0), tokyo),
          ],
          const [],
          null,
        ),
        now,
        dayStart,
      );
      expect(
        [for (final p in day.plan) p.plan.id],
        ['p-t', 'p-a', 'p-b', 'p-c'],
      );
      expect(day.plan.every((p) => p.status == PlanStatus.notStarted), isTrue);
      expect(day.closed, 0);
    });

    test('the date of a plan is its outlet\'s: in Tokyo it is already the '
        'next day', () {
      final evening = DateTime.utc(
        2026,
        10,
        18,
        20,
      ); // 05:00 on the 19th in Tokyo
      final day = myDay(
        DayRows(
          [
            (planRow('p-18', 't', '2026-10-18'), tokyo),
            (planRow('p-19', 't', '2026-10-19'), tokyo),
          ],
          const [],
          null,
        ),
        evening,
        dayStart,
      );
      expect([for (final p in day.plan) p.plan.id], ['p-19']);
    });

    test('visits match a planned visit by outlet and local date; the rest are '
        'outside the plan', () {
      final draft = visitAt(
        'v-draft',
        b,
        now.subtract(const Duration(minutes: 5)),
        status: VisitStatus.draft,
      );
      final done = visitAt(
        'v-done',
        a,
        now.subtract(const Duration(hours: 1)),
        status: VisitStatus.accepted,
      );
      final yesterday = visitAt(
        'v-yesterday',
        a,
        now.subtract(const Duration(days: 1)),
      );
      final unplanned = visitAt(
        'v-other',
        c,
        now.subtract(const Duration(hours: 2)),
      );
      final day = myDay(
        DayRows(
          [
            (planRow('p-a', 'a', '2026-10-18', position: 1), a),
            (planRow('p-b', 'b', '2026-10-18', position: 2), b),
          ],
          [draft, done, unplanned, yesterday],
          null,
        ),
        now,
        dayStart,
      );
      expect(
        [for (final p in day.plan) (p.plan.id, p.status, p.visit?.id)],
        [
          ('p-a', PlanStatus.completed, 'v-done'),
          ('p-b', PlanStatus.inProgress, 'v-draft'),
        ],
      );
      expect(day.closed, 1);
      expect([for (final v in day.inProgress) v.visit.id], ['v-draft']);
      // Yesterday's visit is neither in today's plan nor today.
      expect([for (final v in day.other) v.visit.id], ['v-other']);
      expect(day.isEmpty, isFalse);
      expect(myDay(const DayRows([], [], null), now, dayStart).isEmpty, isTrue);
    });

    test('after midnight finished visits of yesterday stay while their edit '
        'window is open (Г5, ADR-0047 p. 2)', () {
      // 01:00 on the 19th in Warsaw; the window of the 18th closes at 02:00.
      final night = DateTime.utc(2026, 10, 18, 23);
      final nightStart = DateTime.utc(2026, 10, 18, 22);
      final late = visitAt('v-late', a, DateTime.utc(2026, 10, 18, 18));
      final early = visitAt(
        'v-early',
        b,
        DateTime.utc(2026, 10, 18, 7),
        status: VisitStatus.accepted,
      );
      final rejected = visitAt(
        'v-rejected',
        c,
        DateTime.utc(2026, 10, 18, 9),
        status: VisitStatus.rejected,
      );
      final cancelled = VisitSummary(
        visitAt(
          'v-cancelled',
          c,
          DateTime.utc(2026, 10, 18, 10),
        ).visit.copyWith(cancelledAt: Value(DateTime.utc(2026, 10, 18, 10))),
        c,
      );
      final older = visitAt('v-older', a, DateTime.utc(2026, 10, 17, 10));
      DayRows rows(int hours) => DayRows(
        const [],
        [late, early, rejected, cancelled, older],
        null,
        editWindowHours: hours,
      );

      final open = myDay(rows(2), night, nightStart);
      expect(
        [for (final v in open.correctable) v.visit.id],
        ['v-late', 'v-early'],
      );
      expect(open.correctableUntil, DateTime.utc(2026, 10, 19));
      expect(open.other, isEmpty);
      expect(open.isEmpty, isFalse);
      // Without extra hours the window closed at midnight.
      expect(myDay(rows(0), night, nightStart).correctable, isEmpty);
      // At 02:00 it closes.
      final closed = myDay(rows(2), DateTime.utc(2026, 10, 19), nightStart);
      expect(closed.correctable, isEmpty);
      expect(closed.correctableUntil, isNull);
    });

    test('a planned visit no template can start is marked (Г2)', () {
      final config = currentConfig(slice1Config(unplanned: false));
      final day = myDay(
        DayRows(
          [
            (planRow('p-ok', 'a', '2026-10-18', position: 1), a),
            (planRow('p-gone', 'b', '2026-10-18', template: 'gone'), b),
          ],
          const [],
          config,
        ),
        now,
        dayStart,
      );
      expect(
        [for (final p in day.plan) (p.plan.id, p.noForm)],
        [('p-ok', false), ('p-gone', true)],
      );
    });
  });

  group('templates at an outlet with a plan (ADR-0036 p. 2, ADR-0045)', () {
    final planned = slice1Config(unplanned: false);

    test('without a plan only allow_unplanned; with one any that applies, or '
        'the one the plan names', () {
      final config = currentConfig(planned);
      final a = outletRow('a');
      List<String> keys({PlannedVisitRow? plan}) => [
        for (final t in availableTemplates(config, a, plan: plan)) t.key,
      ];
      expect(keys(), isEmpty);
      expect(keys(plan: planRow('p', 'a', '2026-10-18')), [
        'slice1_visit',
        'photo_check',
      ]);
      expect(
        keys(plan: planRow('p', 'a', '2026-10-18', template: 'photo_check')),
        ['photo_check'],
      );
      expect(
        keys(plan: planRow('p', 'a', '2026-10-18', template: 'gone')),
        isEmpty,
      );
    });

    test('the template a plan names still needs applies_to', () {
      final config = currentConfig(skuConfig());
      final plan = planRow('p', 'b', '2026-10-18', template: 'shelf');
      expect(
        availableTemplates(config, outletRow('b', chain: 'B'), plan: plan),
        isEmpty,
      );
      expect(
        [
          for (final t in availableTemplates(
            config,
            outletRow('b', chain: 'A'),
            plan: plan,
          ))
            t.key,
        ],
        ['shelf'],
      );
    });
  });

  group('locateStart: coordinates and the geofence (Г3, S3-3)', () {
    late Directory dir;
    late AppDatabase db;
    late FakeLocation location;
    late FieldWork work;
    // 52.23 N 21.01 E; the outlet 300 m to the north.
    final outlet = outletRow(
      'a',
      latitude: 52.23 + 300 / 111195.08,
      longitude: 21.01,
      radius: 100,
    );
    final now = DateTime.utc(2026, 10, 18, 9);

    Template template([Map<String, Object?>? gps]) => Template.fromJson({
      'key': 't',
      'title': 'T',
      'blocks': <Object?>[],
      'gps': ?gps,
    });

    setUp(() async {
      dir = Directory.systemTemp.createTempSync('sfa_day_plan_test');
      db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'e6' * 32);
      location = FakeLocation();
      work = fieldWork(db, dir, location: location, clock: () => now);
    });

    tearDown(() async {
      await db.close();
      dir.deleteSync(recursive: true);
    });

    test(
      'gps.required: waits up to 10 s and warns outside the radius',
      () async {
        final start = await locateStart(
          work,
          outlet,
          template({'required': true}),
        );
        expect(location.timeLimit, const Duration(seconds: 10));
        expect(start.startedAt, now);
        expect(start.point?.latitude, 52.23);
        expect(
          (start.geofence?.distanceM, start.geofence?.radiusM),
          (300, 100),
        );
        expect(start.warn, isTrue);
      },
    );

    test('inside the radius, or without gps.required, no warning', () async {
      location.fix = GeoPoint(52.23 + 250 / 111195.08, 21.01, 5);
      final inside = await locateStart(
        work,
        outlet,
        template({'required': true}),
      );
      expect((inside.geofence?.distanceM, inside.warn), (50, false));

      location.fix = const GeoPoint(52.23, 21.01, 5);
      final optional = await locateStart(work, outlet, template());
      expect(location.timeLimit, optionalFixTimeout);
      expect((optional.geofence?.outside, optional.warn), (true, false));
    });

    test('without coordinates of the start or of the outlet: no geofence, no '
        'warning; the visit still starts', () async {
      final required = template({'required': true});
      final noOutletPoint = await locateStart(work, outletRow('b'), required);
      expect((noOutletPoint.geofence, noOutletPoint.warn), (null, false));
      expect(noOutletPoint.point, isNotNull);

      location.enabled = false;
      final noFix = await locateStart(work, outlet, required);
      expect((noFix.point, noFix.geofence, noFix.warn), (null, null, false));
    });
  });
}
