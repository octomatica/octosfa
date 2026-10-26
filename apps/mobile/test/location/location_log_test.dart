import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show OrderingTerm, Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart' show GeoPoint;
import 'package:sfa/location/geolocation.dart';
import 'package:sfa/location/location_log.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';

/// The location log on the phone (L.5, ADR-0124 p. 2–5): what the wrapper records, thinning and
/// the limits of the queue.
void main() {
  late Directory dir;
  late AppDatabase db;
  late DateTime now;
  late List<Object> errors;
  late LocationLog log;
  var n = 0;

  const here = GeoPoint(52.23, 21.01, 8);
  // About 30 m east of [here]: within the thinning distance.
  const near = GeoPoint(52.23, 21.0104, 12);
  // About 140 m east: outside it.
  const far = GeoPoint(52.23, 21.012, 5);

  Future<void> setEnabled(bool enabled) => db
      .into(db.syncState)
      .insertOnConflictUpdate(
        SyncStateCompanion.insert(
          key: SyncState.settings,
          value: Value(jsonEncode({'location_log_enabled': enabled})),
        ),
      );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_location_log_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'e7' * 32);
    await db.saveSession(
      const UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
      const ProjectRow(id: projectId, name: 'Demo Merch'),
    );
    await setEnabled(true);
    now = DateTime.utc(2026, 10, 26, 9);
    errors = [];
    n = 0;
    log = LocationLog(
      db,
      clock: () => now,
      newId: () => 'pt-${++n}',
      onError: (error, _) => errors.add(error),
    );
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<List<LocationPointRow>> points() => (db.select(
    db.locationPoints,
  )..orderBy([(p) => OrderingTerm.asc(p.measuredAt)])).get();

  test('a fix becomes a point of the signed-in user with its source, visit, '
      'accuracy and the device time it came', () async {
    await log.record(here, LocationSource.visitStart, visitId: 'v1');

    final [p] = await points();
    expect(p.id, 'pt-1');
    expect(p.userId, userId);
    expect(p.projectId, projectId);
    expect(p.source, 'visit_start');
    expect(p.visitId, 'v1');
    expect((p.latitude, p.longitude, p.accuracyM), (52.23, 21.01, 8.0));
    expect(p.measuredAt.toUtc(), now);
    expect(errors, isEmpty);
  });

  test('the wire names of the sources are those of the API', () {
    expect(LocationSource.values.map((s) => s.wire), [
      'visit_start',
      'visit_finish',
      'photo',
      'task_photo',
      'day_map',
    ]);
  });

  test('the log off in the project, no settings yet or nobody signed in: '
      'nothing is recorded', () async {
    await setEnabled(false);
    await log.record(here, LocationSource.visitStart);
    await (db.delete(
      db.syncState,
    )..where((s) => s.key.equals(SyncState.settings))).go();
    await log.record(here, LocationSource.visitStart);
    await setEnabled(true);
    await db.delete(db.users).go();
    await log.record(here, LocationSource.visitStart);

    expect(await points(), isEmpty);
    expect(errors, isEmpty);
  });

  test('a fix without accuracy or with a value JSON cannot carry is not '
      'recorded: the API needs it', () async {
    await log.record(const GeoPoint(52.23, 21.01), LocationSource.dayMap);
    await log.record(
      const GeoPoint(52.23, 21.01, double.nan),
      LocationSource.visitStart,
    );
    await log.record(
      const GeoPoint(double.infinity, 21.01, 8),
      LocationSource.visitStart,
    );

    expect(await points(), isEmpty);
  });

  group('thinning (p. 4, G-2)', () {
    test('the day map opened five times in a minute at one place gives one '
        'point', () async {
      for (var i = 0; i < 5; i++) {
        await log.record(i.isEven ? here : near, LocationSource.dayMap);
        now = now.add(const Duration(seconds: 12));
      }

      expect((await points()).map((p) => p.source), ['day_map']);
    });

    test('the start and finish of a visit are always recorded', () async {
      await log.record(here, LocationSource.dayMap);
      await log.record(here, LocationSource.visitStart, visitId: 'v1');
      await log.record(here, LocationSource.photo, visitId: 'v1');
      await log.record(here, LocationSource.taskPhoto, visitId: 'v1');
      await log.record(near, LocationSource.visitFinish, visitId: 'v1');

      expect((await points()).map((p) => p.source), [
        'day_map',
        'visit_start',
        'visit_finish',
      ]);
    });

    test('a point far enough or late enough is recorded', () async {
      await log.record(here, LocationSource.photo);
      await log.record(far, LocationSource.photo);
      now = now.add(const Duration(minutes: 2));
      await log.record(far, LocationSource.photo);

      expect(await points(), hasLength(3));
    });

    test('a clock moved back counts by the size of the move', () async {
      await log.record(here, LocationSource.dayMap);
      now = now.subtract(const Duration(minutes: 1));
      await log.record(here, LocationSource.dayMap);
      now = now.subtract(const Duration(hours: 1));
      await log.record(here, LocationSource.dayMap);

      expect(await points(), hasLength(2));
    });

    test('a sent point still thins the next one: the last point is kept '
        'apart from the queue', () async {
      await log.record(here, LocationSource.dayMap);
      await db.delete(db.locationPoints).go();
      await log.record(here, LocationSource.dayMap);

      expect(await points(), isEmpty);
    });
  });

  group('limits of the queue (p. 5)', () {
    test('points older than 14 days go', () async {
      await log.record(here, LocationSource.visitStart);
      now = now.add(const Duration(days: 13));
      await log.record(here, LocationSource.visitStart);
      now = now.add(const Duration(days: 1, seconds: 1));
      await log.record(here, LocationSource.visitStart);

      expect((await points()).map((p) => p.id), ['pt-2', 'pt-3']);
    });

    test('over 5000 points, the oldest go', () async {
      final start = now;
      await db.batch((b) {
        for (var i = 0; i < maxLocationPoints; i++) {
          b.insert(
            db.locationPoints,
            LocationPointsCompanion.insert(
              id: 'old-${i.toString().padLeft(4, '0')}',
              userId: userId,
              projectId: projectId,
              source: 'visit_start',
              latitude: 52.23,
              longitude: 21.01,
              accuracyM: 8,
              measuredAt: start.add(Duration(seconds: i)),
            ),
          );
        }
      });
      now = start.add(const Duration(hours: 2));
      await log.record(here, LocationSource.visitStart);

      final kept = await points();
      expect(kept, hasLength(maxLocationPoints));
      expect(kept.first.id, 'old-0001');
      expect(kept.last.id, 'pt-1');
    });
  });

  test('a failure is reported and does not reach the caller', () async {
    await db.customStatement('DROP TABLE location_points');

    await log.record(here, LocationSource.visitStart);

    expect(errors, hasLength(1));
  });

  group('the wrapper records (p. 2)', () {
    test('a fix with its source and visit; the caller gets the fix', () async {
      final location = Geolocation(FakeLocation(), log: log);

      final result = await location.current(
        source: LocationSource.photo,
        visitId: 'v1',
      );

      expect(result, isA<LocationFix>());
      final [p] = await points();
      expect((p.source, p.visitId, p.latitude), ('photo', 'v1', 52.23));
    });

    test('no fix — denied, off, timeout — records nothing', () async {
      for (final platform in [
        FakeLocation(granted: LocationAccess.refused),
        FakeLocation(enabled: false),
        FakeLocation(fix: null),
      ]) {
        await Geolocation(
          platform,
          timeout: const Duration(milliseconds: 20),
          log: log,
        ).current(source: LocationSource.visitStart);
      }

      expect(await points(), isEmpty);
    });

    test('access is read without asking; «Open phone settings» goes to the '
        'platform', () async {
      final platform = FakeLocation(granted: LocationAccess.notGranted);
      final location = Geolocation(platform);

      expect(await location.access(), LocationAccess.notGranted);
      expect(platform.requests, 0);
      await location.openSettings();
      expect(platform.settingsOpened, 1);
    });
  });
}
