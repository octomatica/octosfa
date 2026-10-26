import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:sfa_config/sfa_config.dart' show VisitConfig, parseVisitConfig;

import '../api/generated/models/sync_cancel_reason.dart';
import '../sync/app_version.dart' show isOutdated;
import 'db/database.dart';
import 'tasks.dart';
import 'visits.dart' show SnapshotItem;

/// A visit with the name of its outlet, for lists.
class VisitSummary {
  const VisitSummary(this.visit, this.outlet);

  final VisitRow visit;

  /// Null if the outlet is no longer assigned to the worker.
  final OutletRow? outlet;
}

/// Everything a visit screen shows, as stored.
class VisitContent {
  const VisitContent(
    this.visit,
    this.outlet,
    this.answers,
    this.photos, {
    this.outletAttrs,
    this.snapshots = const {},
    this.productAnswers = const {},
    this.tasks = const [],
  });

  final VisitRow visit;
  final OutletRow? outlet;

  /// Attributes of the outlet at the visit start (ADR-0033 p. 3); null for a visit started by a
  /// build without them.
  final Map<String, Object?>? outletAttrs;

  /// The SKU snapshot by per_product block key, in block order; a block with no SKU is absent.
  final Map<String, List<SnapshotItem>> snapshots;

  /// JSON values of the answers to questions of single blocks by question key.
  final Map<String, Object?> answers;

  /// JSON values of the answers to questions of per_product blocks by SKU, then by question key.
  final Map<String, Map<String, Object?>> productAnswers;

  /// Photos of questions by question key, in the order they were taken; a per_product question
  /// has those of every SKU, each in the answer of its SKU. Task photos are in [tasks].
  final Map<String, List<PhotoRow>> photos;

  /// Tasks of supervisors the visit shows, by due date ([FieldData.watchVisit]).
  final List<VisitTask> tasks;
}

/// What «My day» is built from (ADR-0045): planned visits of a few days around today with their
/// active outlets, and the worker's visits that may match them.
class DayRows {
  const DayRows(
    this.plans,
    this.visits,
    this.config, {
    this.reasons = const {},
    this.editWindowHours = 0,
  });

  /// Planned visits whose outlet is on the device and active.
  final List<(PlannedVisitRow, OutletRow)> plans;

  /// Drafts and the visits started since the day asked for, newest first.
  final List<VisitSummary> visits;

  /// The current config, for the templates of the plan; null before the first sync.
  final CurrentConfig? config;

  /// Names of the project's cancel reasons by key, for cancelled visits (ADR-0041 p. 4).
  final Map<String, String> reasons;

  /// `settings.edit_window_hours` of the project from the last pull (Г5).
  final int editWindowHours;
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
  FieldData(this._db, {this._appVersion});

  final AppDatabase _db;

  /// Version of this app; null — unknown, never «update the app» (ADR-0044).
  final String? _appVersion;

  /// This app is older than the minimum version the API told last: no new visits (ADR-0044).
  Future<bool> appUpdateRequired() async {
    final row = await (_db.select(
      _db.syncState,
    )..where((s) => s.key.equals(SyncState.minAppVersion))).getSingleOrNull();
    return isOutdated(_appVersion, row?.value);
  }

  /// Active outlets of the user by name; with [own], only their own outlets (true) or only the
  /// team's (false, a supervisor; ADR-0056 p. 3).
  Stream<List<OutletRow>> watchOutlets({bool? own}) =>
      (_db.select(_db.outlets)
            ..where(
              (o) =>
                  o.active.equals(true) &
                  (own == null ? const Constant(true) : o.own.equals(own)),
            )
            ..orderBy([(o) => OrderingTerm.asc(o.name)]))
          .watch();

  /// Visits of [userId] for «My day»: drafts, then the visits started since [dayStart], newest
  /// first.
  Stream<List<VisitSummary>> watchDay(String userId, DateTime dayStart) =>
      _dayQuery(userId, dayStart).watch().map(_draftsFirst);

  JoinedSelectStatement<HasResultSet, dynamic> _dayQuery(
    String userId,
    DateTime dayStart,
  ) =>
      _db.select(_db.visits).join([
          leftOuterJoin(
            _db.outlets,
            _db.outlets.id.equalsExp(_db.visits.outletId),
          ),
        ])
        ..where(
          _db.visits.userId.equals(userId) &
              (_db.visits.status.equalsValue(VisitStatus.draft) |
                  _db.visits.startedAt.isBiggerOrEqualValue(dayStart.toUtc())),
        )
        ..orderBy([OrderingTerm.desc(_db.visits.startedAt)]);

  List<VisitSummary> _draftsFirst(List<TypedResult> rows) {
    final visits = [
      for (final r in rows)
        VisitSummary(r.readTable(_db.visits), r.readTableOrNull(_db.outlets)),
    ];
    // Drafts first (RFC-4: the visit in progress on top).
    return [
      ...visits.where((v) => v.visit.status == VisitStatus.draft),
      ...visits.where((v) => v.visit.status != VisitStatus.draft),
    ];
  }

  /// «My day» of [userId] (ADR-0045): planned visits dated [fromDate]…[toDate] (`YYYY-MM-DD`) and
  /// the visits as [watchDay] gives them since [since]. Follows the plan, outlets, visits and the
  /// current config.
  Stream<DayRows> watchDayRows(
    String userId,
    String projectId,
    DateTime since, {
    required String fromDate,
    required String toDate,
  }) => _db
      // Not `SELECT 1`: drift shares streams of the same SQL, whatever tables they read from.
      .customSelect(
        'SELECT 1 AS day_rows',
        readsFrom: {
          _db.visitPlans,
          _db.outlets,
          _db.visits,
          _db.syncState,
          _db.configVersions,
        },
      )
      .watch()
      .asyncMap((_) async {
        final plans =
            _db.select(_db.visitPlans).join([
              innerJoin(
                _db.outlets,
                _db.outlets.id.equalsExp(_db.visitPlans.outletId),
              ),
            ])..where(
              // A supervisor has the team's plan too: «My day» is their own (ADR-0059 p. 3).
              _db.visitPlans.userId.equals(userId) &
                  _db.visitPlans.date.isBetweenValues(fromDate, toDate) &
                  _db.outlets.active.equals(true),
            );
        return DayRows(
          [
            for (final r in await plans.get())
              (r.readTable(_db.visitPlans), r.readTable(_db.outlets)),
          ],
          _draftsFirst(await _dayQuery(userId, since).get()),
          await currentConfig(projectId),
          reasons: {for (final r in await cancelReasons()) r.key: r.name},
          editWindowHours: await editWindowHours(),
        );
      });

  /// The planned visit of [userId] at [outletId] on [date] (`YYYY-MM-DD` in the outlet's zone):
  /// one per worker, outlet and day (ADR-0036 p. 1).
  Future<PlannedVisitRow?> planAt(
    String userId,
    String outletId,
    String date,
  ) =>
      (_db.select(_db.visitPlans)
            ..where(
              (p) =>
                  p.userId.equals(userId) &
                  p.outletId.equals(outletId) &
                  p.date.equals(date),
            )
            ..limit(1))
          .getSingleOrNull();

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

  /// Photos of finished visits of [userId] not on the server yet.
  Future<int> unsentPhotoCount(String userId) async {
    final count = _db.photos.id.count();
    final query =
        _db.selectOnly(_db.photos).join([
            innerJoin(_db.visits, _db.visits.id.equalsExp(_db.photos.visitId)),
          ])
          ..addColumns([count])
          ..where(
            _db.visits.userId.equals(userId) &
                _db.visits.status.equalsValue(VisitStatus.draft).not() &
                _db.photos.status.equalsValue(PhotoStatus.pending),
          );
    return (await query.getSingle()).read(count) ?? 0;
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

  /// Visit [id] of [userId] on this phone, if any: a card in a chat opens only the user's own
  /// visits (the app shows no visits of others, RFC-4).
  Future<VisitRow?> ownVisit(String id, String userId) => (_db.select(
    _db.visits,
  )..where((v) => v.id.equals(id) & v.userId.equals(userId))).getSingleOrNull();

  /// Task [id] as the last pull brought it, if the phone has it.
  Future<TaskRow?> task(String id) => (_db.select(
    _db.visitTasks,
  )..where((t) => t.id.equals(id))).getSingleOrNull();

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

  /// The last config parsed: «My day» asks for it on every write, and parsing is the costly part.
  (String, VisitConfig)? _parsed;

  /// A stored config version, parsed.
  Future<VisitConfig?> config(String projectId, int version) async {
    final row =
        await (_db.select(_db.configVersions)..where(
              (c) => c.projectId.equals(projectId) & c.version.equals(version),
            ))
            .getSingleOrNull();
    if (row == null) return null;
    if (_parsed case (final document, final config)
        when document == row.document) {
      return config;
    }
    final config = parseVisitConfig(row.document);
    _parsed = (row.document, config);
    return config;
  }

  /// Active SKU of the list [listKey] at [outletId], in snapshot order: category (none last), name,
  /// `external_code` (ADR-0033 p. 2). A static list gives its SKU, a matrix the outlet's rows, an
  /// inactive list none. Null when the list is not on the device.
  Future<List<SnapshotItem>?> assortment(
    String listKey,
    String outletId,
  ) async {
    // The key is unique on the server; a list made again under the same key can stand next to
    // the old one until a refetch of the stream ends: the active one wins.
    final list =
        await (_db.select(_db.productLists)
              ..where((l) => l.key.equals(listKey))
              ..orderBy([(l) => OrderingTerm.desc(l.active)])
              ..limit(1))
            .getSingleOrNull();
    if (list == null) return null;
    if (!list.active) return const [];
    final query = _db.select(_db.products)..where((p) => p.active.equals(true));
    if (list.kind == 'matrix') {
      final rows = _db.selectOnly(_db.outletAssortment)
        ..addColumns([_db.outletAssortment.productId])
        ..where(
          _db.outletAssortment.listId.equals(list.id) &
              _db.outletAssortment.outletId.equals(outletId),
        );
      query.where((p) => p.id.isInQuery(rows));
    } else {
      final ids = (jsonDecode(list.productIds) as List)
          .whereType<String>()
          .map((id) => id.toLowerCase())
          .toList();
      query.where((p) => p.id.isIn(ids));
    }
    query.orderBy([
      (p) => OrderingTerm(expression: p.category, nulls: NullsOrder.last),
      (p) => OrderingTerm.asc(p.name),
      (p) => OrderingTerm.asc(p.externalCode),
    ]);
    return [
      for (final p in await query.get())
        SnapshotItem(
          id: p.id,
          externalCode: p.externalCode,
          name: p.name,
          attrs: productAttributes(p),
        ),
    ];
  }

  /// The version of the current config, if any.
  Future<int?> currentVersion() async =>
      int.tryParse(await _state(SyncState.currentConfig) ?? '');

  /// Whether the SKU streams were pulled to the end for config [version] (ADR-0033 p. 5).
  Future<bool> skuComplete(int version) async =>
      await _state(SyncState.skuComplete) == '$version';

  /// The project flag «Mark the rest: on the shelf» from the last pull (ADR-0031 p. 8).
  Future<bool> markRestOnShelf() async =>
      (await _settings())['mark_rest_on_shelf'] == true;

  /// The project switch «Messenger» from the last pull (ADR-0100 p. 8): the «Chats» tab follows it.
  Stream<bool> watchMessengerEnabled() => _watchSetting('messenger_enabled');

  /// The project switch «Location log» from the last pull (ADR-0124 p. 9): the notice and the
  /// «Location» row of the settings follow it.
  Stream<bool> watchLocationLogEnabled() =>
      _watchSetting('location_log_enabled');

  Stream<bool> _watchSetting(String name) =>
      (_db.select(_db.syncState)
            ..where((s) => s.key.equals(SyncState.settings)))
          .watchSingleOrNull()
          .map((row) {
            final json = row?.value;
            if (json == null) return false;
            try {
              final settings = jsonDecode(json);
              return settings is Map && settings[name] == true;
            } on FormatException {
              return false;
            }
          })
          .distinct();

  /// The worker closed the notice about the location log since it was last turned on (ADR-0124
  /// p. 14).
  Future<bool> locationNoticeSeen() async =>
      await _state(SyncState.locationNoticeSeen) != null;

  /// [seen]: «Got it» on the notice; false: the log is off, the next turning on shows it again.
  Future<void> setLocationNoticeSeen(bool seen) async {
    if (seen) {
      await _db
          .into(_db.syncState)
          .insertOnConflictUpdate(
            SyncStateCompanion.insert(
              key: SyncState.locationNoticeSeen,
              value: const Value('true'),
            ),
          );
    } else {
      await (_db.delete(
        _db.syncState,
      )..where((s) => s.key.equals(SyncState.locationNoticeSeen))).go();
    }
  }

  /// Location points of [userId] in [projectId] waiting for the server, as the settings show
  /// them: those the sync sends.
  Stream<int> watchUnsentLocationPoints(String userId, String projectId) {
    final count = _db.locationPoints.id.count();
    return (_db.selectOnly(_db.locationPoints)
          ..addColumns([count])
          ..where(
            _db.locationPoints.userId.equals(userId) &
                _db.locationPoints.projectId.equals(projectId),
          ))
        .map((row) => row.read(count) ?? 0)
        .watchSingle();
  }

  /// The project flag «last price as a hint» from the last pull (ADR-0068 p. 4).
  Future<bool> priceHint() async => (await _settings())['price_hint'] == true;

  /// Last prices at [outletId] a visit on [visitDate] (`YYYY-MM-DD`) hints, by [lastPriceKey]: from
  /// the [lastPriceDays] up to that day, as the server's window. A [correction] skips the day
  /// itself: the last price of that day may be its own accepted answer (ADR-0072 p. 2).
  Future<Map<String, LastPriceRow>> lastPrices(
    String outletId,
    String visitDate, {
    bool correction = false,
  }) async {
    final day = DateTime.parse(visitDate);
    final from = DateTime.utc(day.year, day.month, day.day - lastPriceDays + 1);
    final rows =
        await (_db.select(_db.lastPrices)..where(
              (p) =>
                  p.outletId.equals(outletId) &
                  p.date.isBiggerOrEqualValue(_isoDate(from)) &
                  (correction
                      ? p.date.isSmallerThanValue(visitDate)
                      : p.date.isSmallerOrEqualValue(visitDate)),
            ))
            .get();
    return {for (final r in rows) lastPriceKey(r.productId, r.questionKey): r};
  }

  /// Hours after the midnight following the visit day while a visit can be corrected, from the
  /// last pull (ADR-0041 p. 4); 0 before the first one.
  Future<int> editWindowHours() async =>
      switch ((await _settings())['edit_window_hours']) {
        final int hours when hours >= 0 => hours,
        _ => 0,
      };

  /// The cancel reasons of the project from the last pull, deactivated ones too (ADR-0041 p. 4):
  /// a visit offers the active ones and names any.
  Future<List<SyncCancelReason>> cancelReasons() async =>
      cancelReasonsOf(await _settings());

  Future<Map<String, Object?>> _settings() async {
    final json = await _state(SyncState.settings);
    if (json == null) return const {};
    try {
      final settings = jsonDecode(json);
      return settings is Map<String, Object?> ? settings : const {};
    } on FormatException {
      return const {};
    }
  }

  Future<String?> _state(String key) async => (await (_db.select(
    _db.syncState,
  )..where((s) => s.key.equals(key))).getSingleOrNull())?.value;

  /// Open tasks of [userId] by outlet with the end of their due day (ADR-0058 p. 4): the outlet
  /// cards mark those not expired at the time they are shown. A task done by a visit finished on
  /// the phone is not open (Г10).
  Stream<Map<String, List<DateTime>>> watchOpenTasks(String userId) =>
      (_db.select(_db.visitTasks)..where(
            (t) =>
                t.assigneeId.equals(userId) &
                t.status.equalsValue(TaskStatus.open) &
                t.id.isInQuery(_doneOnPhone()).not(),
          ))
          .watch()
          .map((rows) {
            final byOutlet = <String, List<DateTime>>{};
            for (final t in rows) {
              (byOutlet[t.outletId] ??= []).add(t.expiresAt);
            }
            return byOutlet;
          });

  /// Tasks a finished visit on the phone marked done, other than [except] (Г10): the server
  /// closes them once it has the visit, but the phone shows them done at once. A rejected visit
  /// closes nothing.
  Expression<bool> _doneByFinished(String? except) {
    var where =
        _db.taskResults.done.equals(true) &
        _db.visits.status.isInValues([
          VisitStatus.completed,
          VisitStatus.accepted,
        ]) &
        _db.visits.cancelledAt.isNull();
    if (except != null) {
      where = where & _db.taskResults.visitId.equals(except).not();
    }
    return where;
  }

  JoinedSelectStatement<HasResultSet, dynamic> _doneOnPhone([String? except]) =>
      _db.selectOnly(_db.taskResults).join([
          innerJoin(
            _db.visits,
            _db.visits.id.equalsExp(_db.taskResults.visitId),
            useColumns: false,
          ),
        ])
        ..addColumns([_db.taskResults.taskId])
        ..where(_doneByFinished(except));

  /// A visit with its outlet, answers, photos, SKU snapshot and tasks; follows every change, the
  /// sync's included.
  Stream<VisitContent?> watchVisit(String visitId) => _db
      .customSelect(
        'SELECT 1',
        readsFrom: {
          _db.visits,
          _db.answers,
          _db.photos,
          _db.visitProducts,
          _db.visitTasks,
          _db.taskResults,
        },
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
    final byTask = <String, List<PhotoRow>>{};
    for (final p in photos) {
      if (p.taskId case final task?) {
        (byTask[task] ??= []).add(p);
      } else if (p.questionKey case final key?) {
        (byQuestion[key] ??= []).add(p);
      }
    }
    final items =
        await (_db.select(_db.visitProducts)
              ..where((p) => p.visitId.equals(visitId))
              ..orderBy([(p) => OrderingTerm.asc(p.position)]))
            .get();
    final snapshots = <String, List<SnapshotItem>>{};
    for (final p in items) {
      (snapshots[p.blockKey] ??= []).add(
        SnapshotItem(
          id: p.productId,
          externalCode: p.externalCode,
          name: p.name,
          attrs: _object(p.attrs),
        ),
      );
    }
    final single = <String, Object?>{};
    final byProduct = <String, Map<String, Object?>>{};
    for (final a in answers) {
      final product = a.product;
      (product == null ? single : byProduct[product] ??= {})[a.questionKey] =
          jsonDecode(a.value);
    }
    return VisitContent(
      row,
      await outlet(row.outletId),
      single,
      byQuestion,
      outletAttrs: row.outletAttrs == null ? null : _object(row.outletAttrs!),
      snapshots: snapshots,
      productAnswers: byProduct,
      tasks: await _visitTasks(row, byTask),
    );
  }

  /// The tasks [visit] shows (Г10, ADR-0058 p. 4), in any template: those it has a result for,
  /// and while it is a draft, the tasks of its author at its outlet that were open when it started
  /// and that no other finished visit on the phone did.
  Future<List<VisitTask>> _visitTasks(
    VisitRow visit,
    Map<String, List<PhotoRow>> photos,
  ) async {
    final results = {
      for (final r in await (_db.select(
        _db.taskResults,
      )..where((r) => r.visitId.equals(visit.id))).get())
        r.taskId: r,
    };
    final query = _db.select(_db.visitTasks)
      ..where((t) {
        final inVisit = t.id.isIn(results.keys);
        if (visit.status != VisitStatus.draft) return inVisit;
        return inVisit |
            (t.assigneeId.equals(visit.userId) &
                t.outletId.equals(visit.outletId) &
                t.status.equalsValue(TaskStatus.open) &
                t.expiresAt.isBiggerThanValue(visit.startedAt) &
                t.id.isInQuery(_doneOnPhone(visit.id)).not());
      })
      ..orderBy([
        (t) => OrderingTerm.asc(t.dueDate),
        (t) => OrderingTerm.asc(t.id),
      ]);
    return [
      for (final t in await query.get())
        VisitTask(t, results[t.id], photos[t.id] ?? const []),
    ];
  }
}

/// The condition attributes of a SKU (ADR-0026 p. 2): `brand` and `category` with a value and the
/// extra attributes of the import.
Map<String, Object?> productAttributes(ProductRow product) => {
  for (final (name, value) in [
    ('brand', product.brand),
    ('category', product.category),
  ])
    if (value != null && value.isNotEmpty) name: value,
  ..._object(product.attributes),
};

/// The cancel reasons of stored project [settings], read by the generated model; a malformed entry
/// is skipped.
List<SyncCancelReason> cancelReasonsOf(Map<String, Object?> settings) => [
  for (final r
      in settings['cancel_reasons'] is List
          ? settings['cancel_reasons']! as List
          : const [])
    ?_cancelReason(r),
];

SyncCancelReason? _cancelReason(Object? json) {
  if (json is! Map<String, Object?>) return null;
  try {
    return SyncCancelReason.fromJson(json);
  } on TypeError {
    return null;
  }
}

Map<String, Object?> _object(String json) {
  try {
    final value = jsonDecode(json);
    return value is Map<String, Object?> ? value : const {};
  } on FormatException {
    return const {};
  }
}

/// Key of a last price in [FieldData.lastPrices].
String lastPriceKey(String productId, String questionKey) =>
    '$productId/$questionKey';

// The data layer does not import the UI's `isoDay`; as `team.dart` and the sync service.
String _isoDate(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-'
    '${d.month.toString().padLeft(2, '0')}-'
    '${d.day.toString().padLeft(2, '0')}';
