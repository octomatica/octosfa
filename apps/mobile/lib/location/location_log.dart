import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:sfa_config/sfa_config.dart' show distanceMeters;
import 'package:uuid/uuid.dart';

import '../data/db/database.dart';
import '../data/visits.dart';

/// Where the app took a position (ADR-0124 p. 2): the only callers of the location wrapper. A new
/// caller needs this ADR changed first (p. 1, `test/architecture_test.dart`).
enum LocationSource {
  visitStart('visit_start'),
  visitFinish('visit_finish'),
  photo('photo'),
  taskPhoto('task_photo'),
  dayMap('day_map');

  const LocationSource(this.wire);

  /// `source` of `POST /location-points`.
  final String wire;

  /// The start and finish of a visit are always recorded, the others are thinned (p. 4).
  bool get thinned => this != visitStart && this != visitFinish;
}

/// Points of other sources closer than this in time and place to the last one are skipped (p. 4).
const locationThinTime = Duration(minutes: 2);
const locationThinMeters = 50.0;

/// Unsent points stay on the phone at most this long and this many, the oldest go first (p. 5).
const locationRetention = Duration(days: 14);
const maxLocationPoints = 5000;

/// The lazy location log on the phone (ADR-0124): stores the positions the location wrapper got
/// anyway, while the project has the log on (`location_log_enabled` of the last pull). It never
/// asks for a position itself. A failure is reported and swallowed: the log must not break a visit.
class LocationLog {
  LocationLog(
    this._db, {
    DateTime Function()? clock,
    String Function()? newId,
    this.onError,
  }) : _clock = clock ?? DateTime.now,
       _newId = newId ?? const Uuid().v4;

  final AppDatabase _db;
  final DateTime Function() _clock;
  final String Function() _newId;
  final void Function(Object error, StackTrace stack)? onError;

  /// Records [point] measured now for [source], with the visit it belongs to. The time is the
  /// device clock when the fix came, not the fix's own (p. 7).
  Future<void> record(
    GeoPoint point,
    LocationSource source, {
    String? visitId,
  }) async {
    final accuracy = point.accuracyM;
    // A value JSON cannot carry would stop every batch it is in.
    if (accuracy == null ||
        !accuracy.isFinite ||
        !point.latitude.isFinite ||
        !point.longitude.isFinite) {
      return;
    }
    try {
      await _db.transaction(() async {
        final session = await _db.loadSession();
        if (session == null || !await _enabled()) return;
        final at = _clock().toUtc();
        if (source.thinned && await _nearLast(point, at)) return;
        await _db
            .into(_db.locationPoints)
            .insert(
              LocationPointsCompanion.insert(
                id: _newId(),
                userId: session.$1.id,
                projectId: session.$2.id,
                source: source.wire,
                latitude: point.latitude,
                longitude: point.longitude,
                accuracyM: accuracy,
                measuredAt: at,
                visitId: Value(visitId),
              ),
            );
        await _db
            .into(_db.syncState)
            .insertOnConflictUpdate(
              SyncStateCompanion.insert(
                key: SyncState.locationLast,
                value: Value(
                  jsonEncode({
                    'lat': point.latitude,
                    'lon': point.longitude,
                    'at': at.toIso8601String(),
                  }),
                ),
              ),
            );
        await trimLocationPoints(_db, _clock());
      });
    } catch (error, stack) {
      onError?.call(error, stack);
    }
  }

  Future<bool> _enabled() async {
    final row = await (_db.select(
      _db.syncState,
    )..where((s) => s.key.equals(SyncState.settings))).getSingleOrNull();
    final json = row?.value;
    if (json == null) return false;
    final settings = jsonDecode(json);
    return settings is Map && settings['location_log_enabled'] == true;
  }

  /// The last recorded point is younger than [locationThinTime] and nearer than
  /// [locationThinMeters]. A clock moved back counts by the size of the move.
  Future<bool> _nearLast(GeoPoint point, DateTime at) async {
    final row = await (_db.select(
      _db.syncState,
    )..where((s) => s.key.equals(SyncState.locationLast))).getSingleOrNull();
    final json = row?.value;
    if (json == null) return false;
    final last = jsonDecode(json);
    if (last is! Map) return false;
    final lastAt = DateTime.tryParse('${last['at']}');
    final lat = last['lat'];
    final lon = last['lon'];
    if (lastAt == null || lat is! num || lon is! num) return false;
    if (at.difference(lastAt).abs() >= locationThinTime) return false;
    return distanceMeters(
          lat.toDouble(),
          lon.toDouble(),
          point.latitude,
          point.longitude,
        ) <
        locationThinMeters;
  }
}

/// Keeps the unsent points within [locationRetention] and [maxLocationPoints], of every user: a
/// worker who left the phone does not keep points on it for long (ADR-0124 p. 5).
Future<void> trimLocationPoints(AppDatabase db, DateTime now) async {
  final points = db.locationPoints;
  await (db.delete(points)..where(
        (p) => p.measuredAt.isSmallerThanValue(
          now.toUtc().subtract(locationRetention),
        ),
      ))
      .go();
  await db.customUpdate(
    'DELETE FROM location_points WHERE id NOT IN '
    '(SELECT id FROM location_points ORDER BY measured_at DESC, id DESC LIMIT ?)',
    variables: [Variable.withInt(maxLocationPoints)],
    updates: {points},
    updateKind: UpdateKind.delete,
  );
}
