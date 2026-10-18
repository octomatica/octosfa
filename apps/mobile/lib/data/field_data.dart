import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:sfa_config/sfa_config.dart' show VisitConfig, parseVisitConfig;

import 'db/database.dart';

/// A visit with the name of its outlet, for lists.
class VisitSummary {
  const VisitSummary(this.visit, this.outlet);

  final VisitRow visit;

  /// Null if the outlet is no longer assigned to the worker.
  final OutletRow? outlet;
}

/// Everything a visit screen shows, as stored.
class VisitContent {
  const VisitContent(this.visit, this.outlet, this.answers, this.photos);

  final VisitRow visit;
  final OutletRow? outlet;

  /// JSON values of the answers by question key.
  final Map<String, Object?> answers;

  /// Photos by question key, in the order they were taken.
  final Map<String, List<PhotoRow>> photos;
}

/// The config new visits are started on.
class CurrentConfig {
  const CurrentConfig(this.version, this.config);

  final int version;
  final VisitConfig config;
}

/// What the screens read from the local database (RFC-1 «Данные на устройстве»). Streams follow
/// every write, the sync's included.
class FieldData {
  FieldData(this._db);

  final AppDatabase _db;

  /// Active outlets of the worker by name.
  Stream<List<OutletRow>> watchOutlets() =>
      (_db.select(_db.outlets)
            ..where((o) => o.active.equals(true))
            ..orderBy([(o) => OrderingTerm.asc(o.name)]))
          .watch();

  /// Visits of [userId] for «My day»: drafts, then the visits started since [dayStart], newest
  /// first.
  Stream<List<VisitSummary>> watchDay(String userId, DateTime dayStart) {
    final query =
        _db.select(_db.visits).join([
            leftOuterJoin(
              _db.outlets,
              _db.outlets.id.equalsExp(_db.visits.outletId),
            ),
          ])
          ..where(
            _db.visits.userId.equals(userId) &
                (_db.visits.status.equalsValue(VisitStatus.draft) |
                    _db.visits.startedAt.isBiggerOrEqualValue(
                      dayStart.toUtc(),
                    )),
          )
          ..orderBy([OrderingTerm.desc(_db.visits.startedAt)]);
    return query.watch().map((rows) {
      final visits = [
        for (final r in rows)
          VisitSummary(r.readTable(_db.visits), r.readTableOrNull(_db.outlets)),
      ];
      // Drafts first (RFC-4: the visit in progress on top).
      return [
        ...visits.where((v) => v.visit.status == VisitStatus.draft),
        ...visits.where((v) => v.visit.status != VisitStatus.draft),
      ];
    });
  }

  /// Visits of [userId] not yet accepted by the server, and the rejected ones, for «Upload».
  Stream<List<VisitSummary>> watchUnsent(String userId) {
    final query =
        _db.select(_db.visits).join([
            leftOuterJoin(
              _db.outlets,
              _db.outlets.id.equalsExp(_db.visits.outletId),
            ),
          ])
          ..where(
            _db.visits.userId.equals(userId) &
                _db.visits.status.isInValues([
                  VisitStatus.completed,
                  VisitStatus.rejected,
                ]),
          )
          ..orderBy([OrderingTerm.desc(_db.visits.startedAt)]);
    return query.watch().map(
      (rows) => [
        for (final r in rows)
          VisitSummary(r.readTable(_db.visits), r.readTableOrNull(_db.outlets)),
      ],
    );
  }

  /// Photos of [userId]'s visits waiting for upload or rejected, for «Upload».
  Stream<List<PhotoRow>> watchUnsentPhotos(String userId) {
    final query =
        _db.select(_db.photos).join([
            innerJoin(_db.visits, _db.visits.id.equalsExp(_db.photos.visitId)),
          ])
          ..where(
            _db.visits.userId.equals(userId) &
                _db.visits.status.equalsValue(VisitStatus.draft).not() &
                _db.photos.status.isInValues([
                  PhotoStatus.pending,
                  PhotoStatus.rejected,
                ]),
          )
          ..orderBy([OrderingTerm.asc(_db.photos.takenAt)]);
    return query.watch().map(
      (rows) => [for (final r in rows) r.readTable(_db.photos)],
    );
  }

  /// The visit [userId] has in progress, if any: one at a time.
  Future<VisitRow?> draftOf(String userId) =>
      (_db.select(_db.visits)
            ..where(
              (v) =>
                  v.userId.equals(userId) &
                  v.status.equalsValue(VisitStatus.draft),
            )
            ..orderBy([(v) => OrderingTerm.desc(v.startedAt)])
            ..limit(1))
          .getSingleOrNull();

  Future<OutletRow?> outlet(String id) => (_db.select(
    _db.outlets,
  )..where((o) => o.id.equals(id))).getSingleOrNull();

  /// The current config of [projectId], if the device has it.
  Future<CurrentConfig?> currentConfig(String projectId) async {
    final row = await (_db.select(
      _db.syncState,
    )..where((s) => s.key.equals(SyncState.currentConfig))).getSingleOrNull();
    final version = int.tryParse(row?.value ?? '');
    if (version == null) return null;
    final config = await this.config(projectId, version);
    return config == null ? null : CurrentConfig(version, config);
  }

  /// A stored config version, parsed.
  Future<VisitConfig?> config(String projectId, int version) async {
    final row =
        await (_db.select(_db.configVersions)..where(
              (c) => c.projectId.equals(projectId) & c.version.equals(version),
            ))
            .getSingleOrNull();
    return row == null ? null : parseVisitConfig(row.document);
  }

  /// A visit with its outlet, answers and photos; follows every change, the sync's included.
  Stream<VisitContent?> watchVisit(String visitId) => _db
      .customSelect(
        'SELECT 1',
        readsFrom: {_db.visits, _db.answers, _db.photos},
      )
      .watch()
      .asyncMap((_) => _loadVisit(visitId));

  Future<VisitContent?> _loadVisit(String visitId) async {
    final row = await (_db.select(
      _db.visits,
    )..where((v) => v.id.equals(visitId))).getSingleOrNull();
    if (row == null) return null;
    final answers = await (_db.select(
      _db.answers,
    )..where((a) => a.visitId.equals(visitId))).get();
    final photos =
        await (_db.select(_db.photos)
              ..where((p) => p.visitId.equals(visitId))
              ..orderBy([(p) => OrderingTerm.asc(p.takenAt)]))
            .get();
    final byQuestion = <String, List<PhotoRow>>{};
    for (final p in photos) {
      (byQuestion[p.questionKey] ??= []).add(p);
    }
    return VisitContent(row, await outlet(row.outletId), {
      for (final a in answers) a.questionKey: jsonDecode(a.value),
    }, byQuestion);
  }
}
