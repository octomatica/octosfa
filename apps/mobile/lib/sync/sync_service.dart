import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;

import 'package:crypto/crypto.dart' as crypto;
import 'package:dio/dio.dart';
import 'package:drift/drift.dart';
import 'package:sfa_config/sfa_config.dart'
    show
        RepeatPerProduct,
        Template,
        conditionAttributes,
        maxSchemaVersion,
        parseVisitConfig;

import '../api/generated/export.dart';
import '../auth/auth_errors.dart';
import '../data/db/database.dart';
import '../data/orders.dart' show OrderRefusal, RefusalCause;
import '../location/location_log.dart' show trimLocationPoints;
import '../security/key_backup.dart';
import 'app_version.dart';
import 'backoff.dart';
import 'process_ports.dart';
import 'sync_status.dart';

/// Stream names of `POST /sync/pull` (ADR-0019 p. 7, ADR-0031).
const outletsStream = 'outlets';
const productsStream = 'products';
const productListsStream = 'product_lists';
const outletAssortmentStream = 'outlet_assortment';
const plansStream = 'plans';
const tasksStream = 'tasks';
const teamStream = 'team';
const lastPricesStream = 'last_prices';

/// Order streams (RFC-7 «Синхронизация вниз», ADR-0131): empty while the user may not order.
const productGroupsStream = 'product_groups';
const priceListsStream = 'price_lists';
const pricesStream = 'prices';
const warehousesStream = 'warehouses';
const stockStream = 'stock';
// `outletOrderDataStream` and `ordersStream` are in `order_tables.dart`.
const orderStreams = [
  productGroupsStream,
  priceListsStream,
  pricesStream,
  warehousesStream,
  stockStream,
  outletOrderDataStream,
  ordersStream,
];

/// The SKU streams: applied only after the config of the same answer (ADR-0031 p. 1).
const skuStreams = [productsStream, productListsStream, outletAssortmentStream];

/// Points of the location log in one `POST /location-points` (ADR-0124 p. 6).
const locationBatch = 500;

/// Re-uploads after `409 not_uploaded` / `size_mismatch` before a photo is rejected (ADR-0018).
const maxPhotoReuploads = 5;

/// Finished visits stay on the device this long (RFC-1 «Очистка»).
const visitRetention = Duration(days: 7);

/// A task stays on the device this long after the end of its due day, unless a visit on the phone
/// has a result of it: the stream no longer sends it (ADR-0054 p. 6, ADR-0058 p. 1).
const taskRetention = Duration(days: 1);

/// One sync session at a time (RFC-1 «Сессия синхронизации»): pull → tasks set and changed on the
/// phone → visits → location points → photos → example photos of tasks set here → example photos
/// to download.
///
/// - Every phase can stop and the next session continues: a pull page is applied in one
///   transaction with its cursor, an outbox entry is deleted only after the server confirmed it.
/// - A trigger during a session queues one more session right after it; such triggers merge
///   (ADR-0021 p. 1).
/// - A failed pull does not stop sending; only a rejected refresh (401) and 403 stop the session
///   (ADR-0021 p. 2).
/// - Each outbox entry has its own retry time; automatic sessions skip entries not due yet, a manual
///   one takes all. No server answer (offline, timeout) ends the phase (ADR-0021 p. 3).
/// - With a [SessionLock], a session also waits for one run by another isolate of the process (a
///   background task of the OS, ADR-0022 p. 3).
class SyncService {
  SyncService({
    required AppDatabase database,
    required Dio api,
    required this._storage,
    DateTime Function()? clock,
    Backoff? backoff,
    this._onError,
    this._lock,
    this._keyBackup,
    this._appVersion,
    this._examplesDirectory,
  }) : _db = database,
       _apiDio = api,
       _client = FallbackClient(api),
       _clock = clock ?? DateTime.now,
       _backoff = backoff ?? Backoff();

  final AppDatabase _db;
  final Dio _apiDio;
  final FallbackClient _client;

  /// Plain client for the presigned `PUT` to the photo storage: no base URL, no auth header.
  final Dio _storage;
  final DateTime Function() _clock;
  final Backoff _backoff;
  final void Function(Object error, StackTrace stack)? _onError;
  final SessionLock? _lock;

  /// The copy of the database key, sent in full sessions until the server has it (ADR-0042 p. 7).
  final KeyBackup? _keyBackup;

  /// Version of this app; null — unknown, never «update the app» (ADR-0044).
  final String? _appVersion;

  /// Where example photos of tasks are downloaded to; null — they are not (ADR-0058 p. 5).
  final Directory? _examplesDirectory;

  Future<void>? _active;
  _Request? _next;
  Completer<void>? _nextDone;
  final _running = StreamController<bool>.broadcast();
  bool _isRunning = false;

  /// An order of this session answered 409 after an attempt of unclear outcome: a pull follows.
  bool _ordersOnServer = false;

  /// Runs a session, or queues one after the session in progress. Completes when the session that
  /// covers this call ends. Never throws.
  ///
  /// [upOnly]: only the phases up (the trigger «visit finished»). [manual]: ignore retry times
  /// (pull to refresh).
  Future<void> sync({bool upOnly = false, bool manual = false}) {
    final request = _Request(upOnly: upOnly, manual: manual);
    if (_active != null) {
      _next = _next?.merge(request) ?? request;
      return (_nextDone ??= Completer<void>()).future;
    }
    return _active = _drain(request);
  }

  Future<void> _drain(_Request first) async {
    var request = first;
    Completer<void>? done;
    _setRunning(true);
    try {
      while (true) {
        final lock = _lock;
        final current = request;
        await (lock == null
            ? _session(current)
            : lock.run(() => _session(current)));
        done?.complete();
        final next = _next;
        if (next == null) return;
        request = next;
        done = _nextDone;
        _next = null;
        _nextDone = null;
      }
    } finally {
      _active = null;
      _setRunning(false);
    }
  }

  void _setRunning(bool value) {
    _isRunning = value;
    // A session may end after dispose: a host app takes OctoSFA off the screen while it runs
    // (ADR-0145 p. 2). Nobody listens any more.
    if (!_running.isClosed) _running.add(value);
  }

  Future<void> _session(_Request request) async {
    var ok = true;
    try {
      final stored = await _db.loadSession();
      if (stored == null) return;
      final user = stored.$1.id;
      final project = stored.$2.id;
      // A deactivated account only sends (ADR-0038 p. 3): its pull would answer 403. Without a
      // pull the session is not a successful sync (ADR-0021 p. 7).
      final pull = !request.upOnly && !await _uploadOnly();
      if (pull) {
        await _keyBackup?.ensure();
        ok = await _pullOrSend(project);
      }
      // A deactivated account sends only visits and photos (`outbox` routes, ADR-0038 p. 3): its
      // tasks would come back 403 and look refused (ADR-0059 p. 4). They wait on the phone.
      final tasks = !await _uploadOnly();
      // Tasks before visits: a visit may carry the result of a task set on this phone
      // (ADR-0058, ADR-0059 p. 4).
      if (tasks) ok = await _sendTasks(user, project, request.manual) && ok;
      ok = await _sendVisits(user, project, request.manual) && ok;
      // Also with an upload-only token: queued orders go before the data is gone (ADR-0132 p. 7,
      // ADR-0139 p. 2).
      ok = await _sendOrders(user, project, request.manual) && ok;
      // A 409 of an order taken back after an unclear attempt: the server has it, the stream
      // `orders` brings it and the draft goes (ADR-0139 p. 3). Also in a session «only up».
      if (_ordersOnServer && !await _uploadOnly()) {
        _ordersOnServer = false;
        await _pullOrSend(project);
      }
      // After the visits, before the photos; its failure does not hold the photos (ADR-0124 p. 6).
      ok = await _sendLocationPoints(user, project, request.manual) && ok;
      ok = await _sendPhotos(user, project, request.manual) && ok;
      if (tasks) {
        ok = await _sendTaskPhotos(user, project, request.manual) && ok;
      }
      // Last and never a failure of the session: the example is a help, not data (ADR-0058 p. 5).
      if (pull) await _downloadExamples(project);
      await _setState(SyncState.noAccess, null);
      if (ok && pull) {
        await _setState(
          SyncState.lastSuccessAt,
          _clock().toUtc().toIso8601String(),
        );
      }
    } on _Stop catch (stop) {
      if (stop.noAccess) await _setState(SyncState.noAccess, 'true');
    } catch (error, stack) {
      _report(error, stack);
    }
    try {
      await _cleanup();
    } catch (error, stack) {
      _report(error, stack);
    }
  }

  /// The pull, or false when it found the account deactivated: the refresh it made returned an
  /// upload-only token, and its 403 must not stop the sending (ADR-0046).
  Future<bool> _pullOrSend(String project) async {
    try {
      return await _pull(project);
    } on _Stop catch (stop) {
      if (stop.noAccess && await _uploadOnly()) return false;
      rethrow;
    }
  }

  Future<bool> _uploadOnly() async =>
      await _state(SyncState.uploadUntil) != null;

  /// Nothing is left for a background task to send (ADR-0022 p. 2): the outbox and the location
  /// points of the signed-in user are empty (ADR-0124 p. 6), nobody is signed in, or access to the
  /// project is denied.
  Future<bool> uploadSettled() async {
    final row = await _db.customSelect('''
SELECT
  (SELECT count(*) FROM users) AS users,
  (SELECT count(*) FROM outbox o
     LEFT JOIN photos p ON o.kind = 'photo' AND p.id = o.entity_id
     JOIN visits v ON v.id = CASE o.kind WHEN 'visit' THEN o.entity_id ELSE p.visit_id END
     WHERE o.kind IN ('visit', 'photo') AND v.user_id = (SELECT id FROM users))
  + $_pendingTasksQuery
  + $_pendingOrdersQuery
  + (SELECT count(*) FROM location_points
       WHERE user_id = (SELECT id FROM users) AND project_id = (SELECT id FROM projects))
  AS pending,
  (SELECT value FROM sync_state WHERE key = 'sync.no_access') AS no_access
''').getSingle();
    return row.read<int>('users') == 0 ||
        row.read<int>('pending') == 0 ||
        row.read<String?>('no_access') == 'true';
  }

  // --- Pull ---------------------------------------------------------------------------------

  /// Pulls the streams page by page, each with its own cursor in one request (RFC-1), then makes
  /// the current config the one of the last answer. True if every request got a server answer and
  /// the config was stored.
  ///
  /// SKU pages of an answer are applied only once its config version is the current one on the
  /// device (ADR-0031 p. 1); otherwise the SKU streams stop for this session with their cursors
  /// where they were. A stream that reached its last page is not asked again in the session; a
  /// version published meanwhile asks the SKU streams again. When all three reach their last page
  /// at the current config, [SyncState.skuComplete] records that version (ADR-0033 p. 5–6); the
  /// first SKU change of a session clears it until then.
  /// `outlets`, `plans`, `tasks`, `team`, `last_prices` and the order streams pages are applied as
  /// they come (ADR-0041, ADR-0058 p. 1, ADR-0068, ADR-0137 p. 2). Every request says `team: true`: this build tells its
  /// own outlets and plans from the team's (ADR-0056 p. 1, ADR-0059 p. 1); `team_status` of the
  /// last answer is kept.
  Future<bool> _pull(String project) async {
    final pending = {
      outletsStream,
      plansStream,
      tasksStream,
      teamStream,
      lastPricesStream,
      ...orderStreams,
      ...skuStreams,
    };
    var skuAllowed = true;
    var skuChanged = false;
    final unserved = <String>{};
    var seen = false;
    int? configVersion;
    int? synced;
    var syncedOk = true;
    Future<bool> syncConfig(int version) async {
      if (synced != version) {
        syncedOk = await _syncConfig(project, version);
        synced = version;
      }
      return syncedOk;
    }

    Future<void> skuChanging() async {
      if (skuChanged) return;
      skuChanged = true;
      await _setState(SyncState.skuComplete, null);
    }

    // The server answers with has_more = false at the latest after all records; the bound only
    // guards against a misbehaving server.
    for (var page = 0; page < 10000 && pending.isNotEmpty; page++) {
      final cursors = <String, String?>{};
      final generations = <String, int?>{};
      for (final stream in pending) {
        final cursor = await _state(SyncState.cursor(stream));
        var generation = int.tryParse(
          await _state(SyncState.fullFetch(stream)) ?? '',
        );
        if (cursor == null && generation == null) {
          generation = await _newGeneration(stream);
          await _setState(SyncState.fullFetch(stream), '$generation');
        }
        cursors[stream] = cursor;
        generations[stream] = generation;
      }
      SyncStreamCursorInput? cursorOf(String stream) => pending.contains(stream)
          ? SyncStreamCursorInput(cursor: cursors[stream])
          : null;
      final SyncPullResponse response;
      try {
        response = await _client.postApiMobileV1ProjectsProjectIdSyncPull(
          projectId: project,
          xDeviceTime: _deviceTime(),
          body: SyncPullRequestInput(
            streams: SyncPullStreamsInput(
              outlets: cursorOf(outletsStream),
              products: cursorOf(productsStream),
              productLists: cursorOf(productListsStream),
              outletAssortment: cursorOf(outletAssortmentStream),
              plans: cursorOf(plansStream),
              tasks: cursorOf(tasksStream),
              team: cursorOf(teamStream),
              lastPrices: cursorOf(lastPricesStream),
              productGroups: cursorOf(productGroupsStream),
              priceLists: cursorOf(priceListsStream),
              prices: cursorOf(pricesStream),
              warehouses: cursorOf(warehousesStream),
              stock: cursorOf(stockStream),
              outletOrderData: cursorOf(outletOrderDataStream),
              orders: cursorOf(ordersStream),
            ),
            team: true,
          ),
        );
      } on DioException catch (e) {
        _failureOf(e);
        return false;
      }
      await _setState(
        SyncState.settings,
        jsonEncode(response.settings.toJson()),
      );
      // A snapshot, not a stream: replaced by every answer, gone when the user is no supervisor.
      await _setState(SyncState.teamStatus, switch (response.teamStatus) {
        final status? => jsonEncode(status.toJson()),
        null => null,
      });
      final version = response.configVersion;
      if (seen && version != configVersion && skuAllowed) {
        pending.addAll(skuStreams.where((s) => !unserved.contains(s)));
      }
      seen = true;
      configVersion = version;
      final streams = response.streams;
      final pages = <String, _Page?>{
        outletsStream: _Page.of(streams.outlets),
        productsStream: _Page.of(streams.products),
        productListsStream: _Page.of(streams.productLists),
        outletAssortmentStream: _Page.of(streams.outletAssortment),
        plansStream: _Page.of(streams.plans),
        tasksStream: _Page.of(streams.tasks),
        teamStream: _Page.of(streams.team),
        lastPricesStream: _Page.of(streams.lastPrices),
        productGroupsStream: _Page.of(streams.productGroups),
        priceListsStream: _Page.of(streams.priceLists),
        pricesStream: _Page.of(streams.prices),
        warehousesStream: _Page.of(streams.warehouses),
        stockStream: _Page.of(streams.stock),
        outletOrderDataStream: _Page.of(streams.outletOrderData),
        ordersStream: _Page.of(streams.orders),
      };
      if (skuStreams.any((s) => pages[s] != null) &&
          version != null &&
          (!await syncConfig(version) ||
              await _state(SyncState.currentConfig) != '$version')) {
        skuAllowed = false;
        pending.removeAll(skuStreams);
      }
      for (final MapEntry(key: stream, value: page) in pages.entries) {
        if (!cursors.containsKey(stream) || !pending.contains(stream)) {
          continue;
        }
        if (page == null) {
          // Asked for but not served: nothing more of it this session.
          pending.remove(stream);
          unserved.add(stream);
          continue;
        }
        final sku = skuStreams.contains(stream);
        if (page.scopeChanged) {
          if (sku) await skuChanging();
          // Start the stream over; the records it does not deliver go after its last page.
          await _db.transaction(() async {
            await _setState(SyncState.cursor(stream), null);
            await _setState(
              SyncState.fullFetch(stream),
              '${await _newGeneration(stream)}',
            );
          });
          continue;
        }
        if (sku && page.count > 0) await skuChanging();
        deleteFiles(
          await _applyPage(project, stream, streams, generations[stream]),
        );
        if (!page.hasMore) pending.remove(stream);
      }
    }
    if (skuAllowed &&
        !skuStreams.any((s) => pending.contains(s) || unserved.contains(s))) {
      if (configVersion == null) {
        await _setState(SyncState.skuComplete, 'none');
      } else if (await syncConfig(configVersion) &&
          await _state(SyncState.currentConfig) == '$configVersion') {
        await _setState(SyncState.skuComplete, '$configVersion');
      }
    }
    if (configVersion == null) return true;
    return syncConfig(configVersion);
  }

  /// A generation no stored record of [stream] has yet.
  Future<int> _newGeneration(String stream) async {
    final (table, column) = _generationOf(stream);
    final latest = column.max();
    final row = await (_db.selectOnly(table)..addColumns([latest])).getSingle();
    final next = (row.read(latest) ?? 0) + 1;
    final now = _clock().microsecondsSinceEpoch;
    return now > next ? now : next;
  }

  (TableInfo, GeneratedColumn<int>) _generationOf(String stream) =>
      switch (stream) {
        outletsStream => (_db.outlets, _db.outlets.fetchGeneration),
        productsStream => (_db.products, _db.products.fetchGeneration),
        productListsStream => (
          _db.productLists,
          _db.productLists.fetchGeneration,
        ),
        plansStream => (_db.visitPlans, _db.visitPlans.fetchGeneration),
        tasksStream => (_db.visitTasks, _db.visitTasks.fetchGeneration),
        teamStream => (_db.teamMembers, _db.teamMembers.fetchGeneration),
        lastPricesStream => (_db.lastPrices, _db.lastPrices.fetchGeneration),
        productGroupsStream => (
          _db.productGroups,
          _db.productGroups.fetchGeneration,
        ),
        priceListsStream => (_db.priceLists, _db.priceLists.fetchGeneration),
        pricesStream => (_db.prices, _db.prices.fetchGeneration),
        warehousesStream => (_db.warehouses, _db.warehouses.fetchGeneration),
        stockStream => (_db.stock, _db.stock.fetchGeneration),
        outletOrderDataStream => (
          _db.outletOrderData,
          _db.outletOrderData.fetchGeneration,
        ),
        ordersStream => (_db.orders, _db.orders.fetchGeneration),
        _ => (_db.outletAssortment, _db.outletAssortment.fetchGeneration),
      };

  /// Applies the page of [stream] in [streams] with its cursor in one transaction. The last page of
  /// a full fetch deletes what the fetch did not deliver (ADR-0019 p. 4); an interrupted fetch never
  /// gets there, so it never empties a table. Returns the files of what it deleted (example photos
  /// of tasks), for [deleteFiles] after the transaction.
  Future<List<String>> _applyPage(
    String project,
    String stream,
    SyncPulledStreams streams,
    int? generation,
  ) => _db.transaction(() async {
    final gen = generation == null
        ? const Value<int>.absent()
        : Value(generation);
    final String? nextCursor;
    final bool hasMore;
    switch (stream) {
      case outletsStream:
        final page = streams.outlets!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final o in page.records) {
            b.insert(
              _db.outlets,
              OutletsCompanion.insert(
                id: o.id.toLowerCase(),
                externalCode: o.externalCode,
                name: o.name,
                publicName: Value(o.publicName),
                address: Value(o.address),
                city: Value(o.city),
                region: Value(o.region),
                chain: Value(o.chain),
                channel: Value(o.channel),
                latitude: Value(o.latitude?.toDouble()),
                longitude: Value(o.longitude?.toDouble()),
                geofenceRadiusM: Value(o.geofenceRadiusM),
                timezone: o.timezone,
                attributes: jsonEncode(o.attributes),
                active: o.active,
                own: Value(o.own),
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case productsStream:
        final page = streams.products!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final p in page.records) {
            b.insert(
              _db.products,
              ProductsCompanion.insert(
                id: p.id.toLowerCase(),
                externalCode: p.externalCode,
                name: p.name,
                brand: Value(p.brand),
                category: Value(p.category),
                attributes: jsonEncode(p.attributes),
                weightKg: Value(p.weightKg),
                vatRate: Value(p.vatRate),
                active: p.active,
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case productListsStream:
        final page = streams.productLists!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final l in page.records) {
            b.insert(
              _db.productLists,
              ProductListsCompanion.insert(
                id: l.id.toLowerCase(),
                key: l.key,
                name: l.name,
                kind: l.kind.json ?? 'unknown',
                active: l.active,
                productIds: jsonEncode([
                  for (final id in l.productIds) id.toLowerCase(),
                ]),
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case plansStream:
        final page = streams.plans!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final p in page.records) {
            final id = p.id.toLowerCase();
            if (!p.active) {
              // Dropped from the plan (ADR-0041 p. 1).
              b.deleteWhere(_db.visitPlans, (r) => r.id.equals(id));
              continue;
            }
            b.insert(
              _db.visitPlans,
              VisitPlansCompanion.insert(
                id: id,
                userId: Value(p.userId.toLowerCase()),
                outletId: p.outletId.toLowerCase(),
                date: p.date,
                templateKey: Value(p.templateKey),
                position: Value(p.position),
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case tasksStream:
        final page = streams.tasks!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final t in page.records) {
            final row = _taskRow(t, gen);
            // The downloaded example stays: the row has no `example_path`.
            b.insert(_db.visitTasks, row, onConflict: DoUpdate((_) => row));
          }
        });
      case teamStream:
        final page = streams.team!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final m in page.records) {
            b.insert(
              _db.teamMembers,
              TeamMembersCompanion.insert(
                id: m.id.toLowerCase(),
                name: m.name,
                role: m.role == SyncTeamMemberRole.supervisor
                    ? TeamRole.supervisor
                    : TeamRole.fieldWorker,
                supervisorId: Value(m.supervisorId?.toLowerCase()),
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case lastPricesStream:
        final page = streams.lastPrices!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final p in page.records) {
            final outletId = p.outletId.toLowerCase();
            final productId = p.productId.toLowerCase();
            if (!p.active) {
              // No price of the triple left in the window (ADR-0068 p. 2).
              b.deleteWhere(
                _db.lastPrices,
                (r) =>
                    r.outletId.equals(outletId) &
                    r.productId.equals(productId) &
                    r.questionKey.equals(p.questionKey),
              );
              continue;
            }
            b.insert(
              _db.lastPrices,
              LastPricesCompanion.insert(
                outletId: outletId,
                productId: productId,
                questionKey: p.questionKey,
                value: p.value,
                date: p.date,
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case productGroupsStream:
        final page = streams.productGroups!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final g in page.records) {
            final id = g.id.toLowerCase();
            if (!g.active) {
              b.deleteWhere(_db.productGroups, (r) => r.id.equals(id));
              continue;
            }
            b.insert(
              _db.productGroups,
              ProductGroupsCompanion.insert(
                id: id,
                name: g.name,
                parentId: Value(g.parentId?.toLowerCase()),
                sortIndex: Value(g.sortIndex),
                productIds: jsonEncode([
                  for (final p in g.productIds) p.toLowerCase(),
                ]),
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case priceListsStream:
        final page = streams.priceLists!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final l in page.records) {
            final id = l.id.toLowerCase();
            if (!l.active) {
              b.deleteWhere(_db.priceLists, (r) => r.id.equals(id));
              continue;
            }
            b.insert(
              _db.priceLists,
              PriceListsCompanion.insert(
                id: id,
                name: l.name,
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case pricesStream:
        final page = streams.prices!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final p in page.records) {
            final id = p.id.toLowerCase();
            if (!p.active) {
              b.deleteWhere(_db.prices, (r) => r.id.equals(id));
              continue;
            }
            b.insert(
              _db.prices,
              PricesCompanion.insert(
                id: id,
                priceListId: p.priceListId.toLowerCase(),
                productId: p.productId.toLowerCase(),
                price: p.price,
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case warehousesStream:
        final page = streams.warehouses!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final w in page.records) {
            final id = w.id.toLowerCase();
            if (!w.active) {
              b.deleteWhere(_db.warehouses, (r) => r.id.equals(id));
              continue;
            }
            b.insert(
              _db.warehouses,
              WarehousesCompanion.insert(
                id: id,
                name: w.name,
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case stockStream:
        final page = streams.stock!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final s in page.records) {
            final id = s.id.toLowerCase();
            if (!s.active) {
              b.deleteWhere(_db.stock, (r) => r.id.equals(id));
              continue;
            }
            b.insert(
              _db.stock,
              StockCompanion.insert(
                id: id,
                warehouseId: s.warehouseId.toLowerCase(),
                productId: s.productId.toLowerCase(),
                quantity: s.quantity,
                updatedAt: s.updatedAt,
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case outletOrderDataStream:
        final page = streams.outletOrderData!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final d in page.records) {
            // The record replaces the outlet's data whole (ADR-0131 p. 4, spec R-STORE-2).
            b.insert(
              _db.outletOrderData,
              OutletOrderDataCompanion.insert(
                outletId: d.outletId.toLowerCase(),
                contracts: jsonEncode([
                  for (final c in d.contracts) _contractJson(c),
                ]),
                promos: jsonEncode([
                  for (final p in d.promos)
                    {...p.toJson(), 'id': p.id.toLowerCase()},
                ]),
                closedDays: jsonEncode(d.closedDays),
                lastContractId: Value(d.lastContractId?.toLowerCase()),
                lastWarehouseId: Value(d.lastWarehouseId?.toLowerCase()),
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
      case ordersStream:
        final page = streams.orders!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _storeOrders(page.records, generation: generation);
      default:
        final page = streams.outletAssortment!;
        (nextCursor, hasMore) = (page.nextCursor, page.hasMore);
        await _db.batch((b) {
          for (final a in page.records) {
            final id = a.id.toLowerCase();
            if (!a.active) {
              // The pair left the assortment (ADR-0031 p. 4).
              b.deleteWhere(_db.outletAssortment, (r) => r.id.equals(id));
              continue;
            }
            b.insert(
              _db.outletAssortment,
              OutletAssortmentCompanion.insert(
                id: id,
                listId: a.listId.toLowerCase(),
                outletId: a.outletId.toLowerCase(),
                productId: a.productId.toLowerCase(),
                fetchGeneration: gen,
              ),
              mode: InsertMode.insertOrReplace,
            );
          }
        });
    }
    await _setState(SyncState.cursor(stream), nextCursor);
    var files = const <String>[];
    if (!hasMore && generation != null) {
      final (table, column) = _generationOf(stream);
      final stale = column.isNull() | column.equals(generation).not();
      if (stream == tasksStream) {
        // A task a visit on the phone has a result of stays: the visit shows it (ADR-0058 p. 1).
        files = await _db.deleteTasks(
          stale & _db.visitTasks.id.isInQuery(_taskIdsInVisits()).not(),
        );
      } else {
        await (_db.delete(table)..where((_) => stale)).go();
      }
      await _setState(SyncState.fullFetch(stream), null);
    }
    return files;
  });

  /// A contract of the stream `outlet_order_data` with its ids in lower case, as every id stored.
  static Map<String, Object?> _contractJson(SyncContract c) => {
    ...c.toJson(),
    'id': c.id.toLowerCase(),
    'counterparty_id': c.counterpartyId.toLowerCase(),
    'price_list_id': c.priceListId.toLowerCase(),
    'warehouse_id': c.warehouseId?.toLowerCase(),
    'price_rules': [
      for (final r in c.priceRules)
        {
          'product_id': r.productId?.toLowerCase(),
          'group_id': r.groupId?.toLowerCase(),
          'price_list_id': r.priceListId.toLowerCase(),
        },
    ],
  };

  /// A task as the server tells it (stream `tasks`, answers of `PUT`/`PATCH /tasks`).
  static VisitTasksCompanion _taskRow(SyncTask t, Value<int> generation) =>
      VisitTasksCompanion.insert(
        id: t.id.toLowerCase(),
        assigneeId: t.assigneeId.toLowerCase(),
        authorId: t.authorId.toLowerCase(),
        outletId: t.outletId.toLowerCase(),
        dueDate: t.dueDate,
        expiresAt: t.expiresAt.toUtc(),
        description: t.description,
        photoRequired: t.photoRequired,
        status: switch (t.status) {
          SyncTaskStatus.open => TaskStatus.open,
          SyncTaskStatus.done => TaskStatus.done,
          // An unknown status: nothing to do on it.
          _ => TaskStatus.cancelled,
        },
        doneAt: Value(t.doneAt?.toUtc()),
        examplePhotoId: Value(t.examplePhotoId?.toLowerCase()),
        examplePhotoUploaded: t.examplePhotoUploaded,
        fetchGeneration: generation,
      );

  /// Stores the task of a server answer; the generation of a full fetch it may be in stays.
  Future<void> _storeTask(SyncTask task) {
    final row = _taskRow(task, const Value.absent());
    return _db
        .into(_db.visitTasks)
        .insert(row, onConflict: DoUpdate((_) => row));
  }

  JoinedSelectStatement<HasResultSet, dynamic> _taskIdsInVisits() =>
      _db.selectOnly(_db.taskResults)..addColumns([_db.taskResults.taskId]);

  /// Makes [version] the current config, downloading it if it is not on the device (RFC-1).
  Future<bool> _syncConfig(String project, int version) async {
    final current = int.tryParse(await _state(SyncState.currentConfig) ?? '');
    if (current == version) return true;
    // Already known to be newer than this app: not downloaded again every session.
    if (await _state(SyncState.configUpdateRequired) == '$version') return true;
    final stored =
        await (_db.select(_db.configVersions)..where(
              (c) => c.projectId.equals(project) & c.version.equals(version),
            ))
            .getSingleOrNull();
    final Response<String> response;
    try {
      // The generated method returns no headers and treats 304 as an error: plain request.
      response = await _apiDio.get<String>(
        '/api/mobile/v1/projects/$project/config/$version',
        options: Options(
          responseType: ResponseType.plain,
          headers: {
            'x-device-time': _deviceTime(),
            if (stored?.etag != null) 'if-none-match': stored!.etag,
          },
          validateStatus: (status) => status == 200 || status == 304,
        ),
      );
    } on DioException catch (e) {
      _failureOf(e);
      return false;
    }
    if (response.statusCode == 304 && stored != null) {
      await _makeCurrent(project, version);
      return true;
    }
    final document = response.data;
    if (document == null || response.statusCode != 200) return false;
    final schemaVersion = _schemaVersionOf(document);
    if (schemaVersion == null || schemaVersion > maxSchemaVersion) {
      // Newer than this app: keep visiting on the last config it understands (ADR-0021 p. 9).
      await _setState(SyncState.configUpdateRequired, '$version');
      return true;
    }
    try {
      parseVisitConfig(document);
    } on FormatException catch (error, stack) {
      _report(error, stack);
      return false;
    }
    await _db.transaction(() async {
      await _db
          .into(_db.configVersions)
          .insertOnConflictUpdate(
            ConfigVersionsCompanion.insert(
              projectId: project,
              version: version,
              document: document,
              etag: Value(response.headers.value('etag')),
            ),
          );
      await _makeCurrent(project, version);
    });
    return true;
  }

  Future<void> _makeCurrent(String project, int version) =>
      _db.transaction(() async {
        await _setState(SyncState.currentConfig, '$version');
        await _setState(SyncState.configUpdateRequired, null);
        // Kept: the current version and those of every visit on the phone: drafts (RFC-1
        // `config_versions`), finished visits not yet sent — their `context` is cut to the
        // attributes of their template (ADR-0033) — and sent or rejected ones: they open for
        // reading and «Edit» (ADR-0047 p. 2).
        final drafts = _db.selectOnly(_db.visits)
          ..addColumns([_db.visits.configVersion])
          ..where(_db.visits.projectId.equals(project));
        await (_db.delete(_db.configVersions)..where(
              (c) =>
                  c.projectId.equals(project).not() |
                  (c.version.equals(version).not() &
                      c.version.isInQuery(drafts).not()),
            ))
            .go();
      });

  static int? _schemaVersionOf(String document) {
    try {
      final json = jsonDecode(document);
      final value = json is Map ? json['schema_version'] : null;
      return value is int ? value : null;
    } on FormatException {
      return null;
    }
  }

  // --- Visits -------------------------------------------------------------------------------

  /// Sends the finished visits of [user] in [project]; one failing visit does not block the others.
  Future<bool> _sendVisits(String user, String project, bool manual) async {
    var ok = true;
    for (final entry in await _due(OutboxKind.visit, manual)) {
      switch (await _guard(entry, () => _sendVisit(entry, user, project))) {
        case _Outcome.done:
          break;
        case _Outcome.failed:
          ok = false;
        case _Outcome.offline:
          return false;
      }
    }
    return ok;
  }

  Future<_Outcome> _sendVisit(
    OutboxRow entry,
    String user,
    String project,
  ) async {
    {
      // The row, its answers and photos in one read: «Edit» between them would mix revisions.
      final read = await _db.transaction(() async {
        final visit =
            await (_db.select(_db.visits)..where(
                  (v) =>
                      v.id.equals(entry.entityId) &
                      v.userId.equals(user) &
                      v.projectId.equals(project),
                ))
                .getSingleOrNull();
        return visit == null ? null : (visit, await _visitBody(visit));
      });
      if (read == null) return _Outcome.done;
      final (visit, body) = read;
      final VisitAccepted accepted;
      try {
        accepted = await _client.putApiMobileV1ProjectsProjectIdVisitsVisitId(
          projectId: project,
          visitId: visit.id,
          xDeviceTime: _deviceTime(),
          body: body,
        );
      } on DioException catch (e) {
        final status = _failureOf(e);
        if (status == null) {
          await _retryLater(entry, 'offline');
          return _Outcome.offline;
        }
        if (status == 400 || status == 409 || status == 422) {
          await _rejectVisit(visit, _codeOf(e) ?? '$status');
          return _Outcome.done;
        }
        await _retryLater(entry, '$status');
        return _Outcome.failed;
      }
      await _acceptVisit(visit, accepted.missingPhotoIds);
      return _Outcome.done;
    }
  }

  /// Reads within the transaction of the caller: the row and what it has must be of one revision.
  Future<VisitUploadInput> _visitBody(VisitRow visit) async {
    final duration = visit.clockAnchorMs == null ? visit.durationMs : null;
    final cancelledAt = visit.cancelledAt;
    if (cancelledAt != null) {
      // A header with the reason: no answers, photos, context or finish (В4, ADR-0040 p. 2).
      return VisitUploadInput(
        outletId: visit.outletId,
        configVersion: visit.configVersion,
        templateKey: visit.templateKey,
        revision: visit.revision,
        status: VisitUploadInputStatus.cancelled,
        startedAt: visit.startedAt.toUtc(),
        start: _location(
          visit.startLatitude,
          visit.startLongitude,
          visit.startAccuracyM,
        ),
        answers: const [],
        photos: const [],
        cancelReason: visit.cancelReason,
        cancelComment: visit.cancelComment,
        cancelledAt: cancelledAt.toUtc(),
        durationSeconds: durationSeconds(duration),
      );
    }
    // A stable order: a repeat with another order is other content for the server (ADR-0017 p. 3).
    final answers =
        await (_db.select(_db.answers)
              ..where((a) => a.visitId.equals(visit.id))
              ..orderBy([(a) => OrderingTerm.asc(a.id)]))
            .get();
    final photos =
        await (_db.select(_db.photos)
              ..where((p) => p.visitId.equals(visit.id))
              ..orderBy([(p) => OrderingTerm.asc(p.rowId)]))
            .get();
    final results =
        await (_db.select(_db.taskResults)
              ..where((r) => r.visitId.equals(visit.id))
              ..orderBy([(r) => OrderingTerm.asc(r.taskId)]))
            .get();
    return VisitUploadInput(
      outletId: visit.outletId,
      configVersion: visit.configVersion,
      templateKey: visit.templateKey,
      revision: visit.revision,
      // UTC: the server keeps instants, local wall time would lose the offset.
      startedAt: visit.startedAt.toUtc(),
      finishedAt: visit.finishedAt!.toUtc(),
      start: _location(
        visit.startLatitude,
        visit.startLongitude,
        visit.startAccuracyM,
      ),
      finish: _location(
        visit.finishLatitude,
        visit.finishLongitude,
        visit.finishAccuracyM,
      ),
      answers: [
        for (final a in answers)
          AnswerInput(
            key: a.questionKey,
            product: a.product,
            value: jsonDecode(a.value),
          ),
      ],
      context: await _contextOf(visit),
      // A correction is the whole visit with its revision and the time it was finished again
      // (RFC-1 p. 4, ADR-0040 p. 3); the duration stays that of the visit at the outlet.
      correctedAt: visit.revision > 1
          ? (visit.correctedAt ?? visit.finishedAt!).toUtc()
          : null,
      durationSeconds: durationSeconds(duration),
      // Null without results: the body and its hash stay those of a build before tasks
      // (ADR-0055 p. 1).
      taskResults: results.isEmpty
          ? null
          : [
              for (final r in results)
                VisitTaskResultInput(
                  taskId: r.taskId,
                  done: r.done,
                  comment: r.comment,
                ),
            ],
      photos: [
        for (final p in photos)
          PhotoMetadataInput(
            id: p.id,
            questionKey: p.questionKey,
            taskId: p.taskId,
            takenAt: p.takenAt.toUtc(),
            source: PhotoMetadataInputSource.fromJson(p.source),
            location: _location(p.latitude, p.longitude, p.accuracyM),
          ),
      ],
    );
  }

  /// What the phone counted conditions by (ADR-0027 p. 1, ADR-0033 p. 4): the outlet attributes
  /// and the SKU snapshot of every per_product block as at the visit start, cut to the attributes
  /// the template's conditions refer to. Null for a visit started by a build without them. Without
  /// the template (its config is gone) every stored attribute goes: the server keeps extra ones.
  Future<VisitContextInput?> _contextOf(VisitRow visit) async {
    final outletJson = visit.outletAttrs;
    if (outletJson == null) return null;
    final items =
        await (_db.select(_db.visitProducts)
              ..where((p) => p.visitId.equals(visit.id))
              ..orderBy([
                (p) => OrderingTerm.asc(p.blockKey),
                (p) => OrderingTerm.asc(p.position),
              ]))
            .get();
    final byBlock = <String, List<VisitProductRow>>{};
    for (final p in items) {
      (byBlock[p.blockKey] ??= []).add(p);
    }
    final template = await _templateOf(visit);
    final used = template == null ? null : conditionAttributes(template);
    final blocks = template == null
        ? byBlock.keys.toList()
        : [
            for (final b in template.blocks)
              if (b.repeat is RepeatPerProduct) b.key,
          ];
    return VisitContextInput(
      outlet: _strings(_object(outletJson), used?.outlet),
      snapshots: [
        for (final block in blocks)
          VisitSnapshotInput(
            block: block,
            products: [
              for (final p in byBlock[block] ?? const <VisitProductRow>[])
                VisitSnapshotProductInput(
                  id: p.productId.toLowerCase(),
                  attrs: _strings(_object(p.attrs), used?.products[block]),
                ),
            ],
          ),
      ],
    );
  }

  Future<Template?> _templateOf(VisitRow visit) async {
    final row =
        await (_db.select(_db.configVersions)..where(
              (c) =>
                  c.projectId.equals(visit.projectId) &
                  c.version.equals(visit.configVersion),
            ))
            .getSingleOrNull();
    if (row == null) return null;
    try {
      return parseVisitConfig(row.document).templates
          .where((t) => t.key == visit.templateKey)
          .firstOrNull;
    } on FormatException {
      return null;
    }
  }

  /// The string attributes of [attrs] named in [names], or all of them without [names].
  static Map<String, String> _strings(
    Map<String, Object?> attrs,
    List<String>? names,
  ) => {
    for (final MapEntry(:key, :value) in attrs.entries)
      if (value is String && (names == null || names.contains(key))) key: value,
  };

  static Map<String, Object?> _object(String json) {
    try {
      final value = jsonDecode(json);
      return value is Map<String, Object?> ? value : const {};
    } on FormatException {
      return const {};
    }
  }

  static LocationInput? _location(double? lat, double? lon, double? accuracy) =>
      lat == null || lon == null
      ? null
      : LocationInput(latitude: lat, longitude: lon, accuracyM: accuracy);

  /// The visit as it was sent is still the one on the phone: «Edit» while it was on the way made
  /// it a draft of the next revision, and the answer to the old one must not touch it
  /// (ADR-0047 p. 2).
  Expression<bool> _asSent($VisitsTable v, VisitRow sent) =>
      v.id.equals(sent.id) &
      v.revision.equals(sent.revision) &
      v.status.equalsValue(VisitStatus.completed);

  /// The server has the visit; photos it does not list as missing are already there.
  Future<void> _acceptVisit(VisitRow sent, List<String> missing) async {
    final visitId = sent.id;
    final missingIds = missing.map((id) => id.toLowerCase()).toSet();
    final files = await _db.transaction(() async {
      final updated =
          await (_db.update(_db.visits)..where((v) => _asSent(v, sent))).write(
            const VisitsCompanion(status: Value(VisitStatus.accepted)),
          );
      if (updated == 0) return const <String>[];
      await _deleteEntry(OutboxKind.visit, visitId);
      final photos =
          await (_db.select(_db.photos)..where(
                (p) =>
                    p.visitId.equals(visitId) &
                    p.status.equalsValue(PhotoStatus.pending),
              ))
              .get();
      final files = <String>[];
      for (final photo in photos) {
        if (missingIds.contains(photo.id.toLowerCase())) {
          // The server awaits it: it uploads even while a correction is open (ADR-0047 p. 4).
          await (_db.update(_db.photos)..where((p) => p.id.equals(photo.id)))
              .write(const PhotosCompanion(awaited: Value(true)));
          continue;
        }
        await _markUploaded(photo.id);
        files.add(photo.filePath);
      }
      return files;
    });
    deleteFiles(files);
  }

  /// The visit and its photos go to «rejected» (RFC-1; ADR-0021 p. 5). Files stay. A correction
  /// after the edit window (`edit_window_closed`) goes there too (S3-5).
  Future<void> _rejectVisit(VisitRow sent, String code) => _db.transaction(
    () async {
      final visitId = sent.id;
      final updated =
          await (_db.update(_db.visits)..where((v) => _asSent(v, sent))).write(
            VisitsCompanion(
              status: const Value(VisitStatus.rejected),
              rejection: Value(code),
              rejectedAt: Value(_clock().toUtc()),
            ),
          );
      if (updated == 0) return;
      await _deleteEntry(OutboxKind.visit, visitId);
      final photos =
          await (_db.select(_db.photos)..where(
                (p) =>
                    p.visitId.equals(visitId) &
                    p.status.equalsValue(PhotoStatus.pending) &
                    // Those of an accepted revision are still awaited (ADR-0047 p. 4).
                    p.awaited.equals(false),
              ))
              .get();
      for (final photo in photos) {
        await _rejectPhoto(photo.id, 'visit_rejected');
      }
    },
  );

  // --- Location points ----------------------------------------------------------------------

  /// Sends the location points of [user] in [project] in batches of [locationBatch], oldest first
  /// (ADR-0124 p. 6). Any answer 200 deletes the batch: the server counts each point accepted, a
  /// duplicate or skipped. 400 deletes it too, reported without coordinates: a repeat does not
  /// help. No answer, 5xx, 429 and others wait for the phase's own retry time, which automatic
  /// sessions keep and a manual one does not; 401 and 403 end the session, as with visits.
  Future<bool> _sendLocationPoints(
    String user,
    String project,
    bool manual,
  ) async {
    if (!manual) {
      final next = DateTime.tryParse(
        await _state(SyncState.locationNextAttempt) ?? '',
      );
      if (next != null && next.isAfter(_clock().toUtc())) return true;
    }
    try {
      while (true) {
        final batch =
            await (_db.select(_db.locationPoints)
                  ..where(
                    (p) => p.userId.equals(user) & p.projectId.equals(project),
                  )
                  ..orderBy([
                    (p) => OrderingTerm.asc(p.measuredAt),
                    (p) => OrderingTerm.asc(p.id),
                  ])
                  ..limit(locationBatch))
                .get();
        if (batch.isEmpty) break;
        try {
          await _client.postApiMobileV1ProjectsProjectIdLocationPoints(
            projectId: project,
            xDeviceTime: _deviceTime(),
            body: LocationPointsUploadInput(
              points: [for (final p in batch) _pointBody(p)],
            ),
          );
        } on DioException catch (e) {
          final status = _failureOf(e);
          if (status != 400) {
            await _locationRetryLater();
            return false;
          }
          _report(LocationBatchRefused(batch.length), StackTrace.current);
        }
        await (_db.delete(
          _db.locationPoints,
        )..where((p) => p.id.isIn([for (final p in batch) p.id]))).go();
      }
    } on _Stop {
      rethrow;
    } catch (error, stack) {
      _report(error, stack);
      await _locationRetryLater();
      return false;
    }
    await _setState(SyncState.locationAttempts, null);
    await _setState(SyncState.locationNextAttempt, null);
    return true;
  }

  static LocationPointUploadInput _pointBody(LocationPointRow p) =>
      LocationPointUploadInput(
        id: p.id,
        source: p.source,
        lat: p.latitude,
        lon: p.longitude,
        accuracyM: p.accuracyM,
        measuredAt: p.measuredAt.toUtc().toIso8601String(),
        visitId: p.visitId,
      );

  Future<void> _locationRetryLater() async {
    final attempts =
        (int.tryParse(await _state(SyncState.locationAttempts) ?? '') ?? 0) + 1;
    await _setState(SyncState.locationAttempts, '$attempts');
    await _setState(
      SyncState.locationNextAttempt,
      _clock().toUtc().add(_backoff.after(attempts)).toIso8601String(),
    );
  }

  // --- Photos -------------------------------------------------------------------------------

  /// Uploads photos of accepted visits (ADR-0018, ADR-0020).
  Future<bool> _sendPhotos(String user, String project, bool manual) async {
    var ok = true;
    for (final entry in await _due(OutboxKind.photo, manual)) {
      switch (await _guard(entry, () => _sendPhoto(entry, user, project))) {
        case _Outcome.done:
          break;
        case _Outcome.failed:
          ok = false;
        case _Outcome.offline:
          return false;
      }
    }
    return ok;
  }

  Future<_Outcome> _sendPhoto(
    OutboxRow entry,
    String user,
    String project,
  ) async {
    final photo = await _photoToSend(entry.entityId, user, project);
    if (photo == null) return _Outcome.done;
    switch (await _uploadPhoto(project, photo)) {
      case _PhotoResult.done:
        await _db.transaction(() => _markUploaded(photo.id));
        deleteFiles([photo.filePath]);
        return _Outcome.done;
      case _PhotoResult.offline:
        await _retryLater(entry, 'offline');
        return _Outcome.offline;
      case _PhotoResult.retry:
        await _retryLater(entry, _lastPhotoError);
        return _Outcome.failed;
      case _PhotoResult.reupload:
        final reuploads = photo.reuploads + 1;
        if (reuploads >= maxPhotoReuploads) {
          await _db.transaction(() => _rejectPhoto(photo.id, _lastPhotoError));
          return _Outcome.done;
        }
        await (_db.update(_db.photos)..where((p) => p.id.equals(photo.id)))
            .write(PhotosCompanion(reuploads: Value(reuploads)));
        await _retryLater(entry, _lastPhotoError);
        return _Outcome.failed;
      case _PhotoResult.rejected:
        await _db.transaction(() => _rejectPhoto(photo.id, _lastPhotoError));
        return _Outcome.done;
    }
  }

  /// Runs [send] for one entry. An unexpected error (a body that does not parse, broken local
  /// data) is reported and delays only this entry, so it cannot block the queue (S1-M1).
  Future<_Outcome> _guard(
    OutboxRow entry,
    Future<_Outcome> Function() send,
  ) async {
    try {
      return await send();
    } on _Stop {
      rethrow;
    } catch (error, stack) {
      _report(error, stack);
      await _retryLater(entry, 'client_error');
      return _Outcome.failed;
    }
  }

  /// The photo of [photoId] if its visit is of [user] in [project] and the server accepted it or
  /// awaits the photo from an accepted revision (ADR-0047 p. 4).
  Future<PhotoRow?> _photoToSend(
    String photoId,
    String user,
    String project,
  ) async {
    final query =
        _db.select(_db.photos).join([
          innerJoin(_db.visits, _db.visits.id.equalsExp(_db.photos.visitId)),
        ])..where(
          _db.photos.id.equals(photoId) &
              _db.photos.status.equalsValue(PhotoStatus.pending) &
              (_db.visits.status.equalsValue(VisitStatus.accepted) |
                  _db.photos.awaited.equals(true)) &
              _db.visits.userId.equals(user) &
              _db.visits.projectId.equals(project),
        );
    final row = await query.getSingleOrNull();
    return row?.readTable(_db.photos);
  }

  String _lastPhotoError = '';

  Future<_PhotoResult> _uploadPhoto(String project, PhotoRow photo) => _upload(
    path: photo.filePath,
    size: photo.sizeBytes,
    sha256: photo.sha256,
    saveDigest: (size, sha256) =>
        (_db.update(_db.photos)..where((p) => p.id.equals(photo.id))).write(
          PhotosCompanion(sizeBytes: Value(size), sha256: Value(sha256)),
        ),
    uploadUrl: (body) =>
        _client.postApiMobileV1ProjectsProjectIdPhotosPhotoIdUploadUrl(
          projectId: project,
          photoId: photo.id,
          body: body,
        ),
    complete: (body) =>
        _client.postApiMobileV1ProjectsProjectIdPhotosPhotoIdComplete(
          projectId: project,
          photoId: photo.id,
          body: body,
        ),
  );

  /// Upload-url → `PUT` to the storage → complete (ADR-0018, ADR-0020), for a photo of a visit
  /// and for the example photo of a task (ADR-0054 p. 5): the same answers.
  Future<_PhotoResult> _upload({
    required String path,
    required int? size,
    required String? sha256,
    required Future<void> Function(int size, String sha256) saveDigest,
    required Future<PhotoUploadUrl> Function(PhotoUploadCompleteInput body)
    uploadUrl,
    required Future<void> Function(PhotoUploadCompleteInput body) complete,
  }) async {
    final file = File(path);
    if (!file.existsSync()) {
      _lastPhotoError = 'file_missing';
      return _PhotoResult.rejected;
    }
    final bytes = await file.readAsBytes();
    if (size == null || sha256 == null) {
      // Before the first upload-url (ADR-0020); kept, so that every attempt sends the same.
      size = bytes.length;
      sha256 = crypto.sha256.convert(bytes).toString();
      await saveDigest(size, sha256);
    }
    final body = PhotoUploadCompleteInput(sizeBytes: size, sha256: sha256);
    final PhotoUploadUrl link;
    try {
      link = await uploadUrl(body);
    } on DioException catch (e) {
      return _photoFailure(e);
    }
    if (link.uploaded) return _PhotoResult.done;
    final url = link.url;
    if (url == null) {
      _lastPhotoError = 'no_url';
      return _PhotoResult.retry;
    }
    try {
      await _storage.put<void>(
        url,
        data: Stream<List<int>>.value(bytes),
        options: Options(headers: {...?link.headers}),
      );
    } on DioException catch (e) {
      // Any storage answer (an expired link too) is retried with a new link (ADR-0021 p. 4).
      if (e.response == null) return _PhotoResult.offline;
      _lastPhotoError = 'storage_${e.response!.statusCode}';
      return _PhotoResult.retry;
    }
    try {
      await complete(body);
    } on DioException catch (e) {
      return _photoFailure(e);
    }
    return _PhotoResult.done;
  }

  _PhotoResult _photoFailure(DioException e) {
    final status = _failureOf(e);
    if (status == null) return _PhotoResult.offline;
    final code = _codeOf(e);
    _lastPhotoError = code ?? '$status';
    return switch ((status, code)) {
      (409, 'not_uploaded' || 'size_mismatch') => _PhotoResult.reupload,
      (404, 'photo_not_found') ||
      (409, 'conflict') ||
      (422, 'too_large') => _PhotoResult.rejected,
      _ => _PhotoResult.retry,
    };
  }

  Future<void> _markUploaded(String photoId) async {
    await (_db.update(_db.photos)..where((p) => p.id.equals(photoId))).write(
      const PhotosCompanion(status: Value(PhotoStatus.uploaded)),
    );
    await _deleteEntry(OutboxKind.photo, photoId);
  }

  Future<void> _rejectPhoto(String photoId, String code) async {
    await (_db.update(_db.photos)..where((p) => p.id.equals(photoId))).write(
      PhotosCompanion(
        status: const Value(PhotoStatus.rejected),
        rejection: Value(code),
        rejectedAt: Value(_clock().toUtc()),
      ),
    );
    await _deleteEntry(OutboxKind.photo, photoId);
  }

  // --- Tasks set and changed on the phone --------------------------------------------------

  /// Sends the tasks [user] set on the phone (`PUT`), then their changes (`PATCH`), in the order
  /// they were made (ADR-0059 p. 4–5). A change waits for the `PUT` of its task.
  Future<bool> _sendTasks(String user, String project, bool manual) async {
    var ok = true;
    for (final kind in [OutboxKind.task, OutboxKind.taskChange]) {
      for (final entry in await _due(kind, manual)) {
        final send = kind == OutboxKind.task
            ? () => _sendTask(entry, user, project)
            : () => _sendTaskChange(entry, user, project);
        switch (await _guard(entry, send)) {
          case _Outcome.done:
            break;
          case _Outcome.failed:
            ok = false;
          case _Outcome.offline:
            return false;
        }
      }
    }
    return ok;
  }

  /// `PUT /tasks/{uuid}` with the body as it was set: a repeat after a lost answer is the same
  /// task (ADR-0054 p. 2). The answer is the task as the server has it.
  Future<_Outcome> _sendTask(
    OutboxRow entry,
    String user,
    String project,
  ) async {
    final row =
        await (_db.select(_db.taskUploads)..where(
              (t) =>
                  t.id.equals(entry.entityId) &
                  t.userId.equals(user) &
                  t.projectId.equals(project) &
                  t.status.equalsValue(TaskUploadStatus.pending),
            ))
            .getSingleOrNull();
    if (row == null) return _Outcome.done;
    final SyncTask task;
    try {
      final response = await _apiDio.put<Map<String, dynamic>>(
        '/api/mobile/v1/projects/$project/tasks/${row.id}',
        data: taskUploadBody(row),
      );
      task = SyncTask.fromJson(response.data!);
    } on DioException catch (e) {
      final status = _taskFailureOf(e);
      if (status == null) {
        await _retryLater(entry, 'offline');
        return _Outcome.offline;
      }
      if (_refused(status)) {
        await _rejectTask(row, _codeOf(e) ?? '$status');
        return _Outcome.done;
      }
      await _retryLater(entry, '$status');
      return _Outcome.failed;
    }
    await _db.transaction(() async {
      await _storeTask(task);
      await _deleteEntry(OutboxKind.task, row.id);
      if (row.examplePath == null) {
        await (_db.delete(
          _db.taskUploads,
        )..where((t) => t.id.equals(row.id))).go();
        return;
      }
      // The example photo goes after the visits and their photos: data before a hint.
      await (_db.update(
        _db.taskUploads,
      )..where((t) => t.id.equals(row.id))).write(
        const TaskUploadsCompanion(status: Value(TaskUploadStatus.sent)),
      );
      await _queue(OutboxKind.taskPhoto, row.id);
    });
    return _Outcome.done;
  }

  /// The server refused a task for good: the supervisor sees it with the reason; its change and
  /// example photo go (ADR-0059 p. 4).
  Future<void> _rejectTask(TaskUploadRow row, String code) async {
    await _db.transaction(() async {
      await (_db.update(
        _db.taskUploads,
      )..where((t) => t.id.equals(row.id))).write(
        TaskUploadsCompanion(
          status: const Value(TaskUploadStatus.rejected),
          rejection: Value(code),
          rejectedAt: Value(_clock().toUtc()),
          examplePath: const Value(null),
        ),
      );
      await (_db.delete(
        _db.taskChanges,
      )..where((c) => c.taskId.equals(row.id))).go();
      for (final kind in [OutboxKind.task, OutboxKind.taskChange]) {
        await _deleteEntry(kind, row.id);
      }
    });
    if (row.examplePath case final path?) deleteFiles([path]);
  }

  /// `PATCH /tasks/{uuid}` with the latest change; the last write wins (RFC-1). A refusal (the task
  /// is done, cancelled or no longer the user's to change) drops the change: the task stays as the
  /// server has it.
  Future<_Outcome> _sendTaskChange(
    OutboxRow entry,
    String user,
    String project,
  ) async {
    final change =
        await (_db.select(_db.taskChanges)..where(
              (c) =>
                  c.taskId.equals(entry.entityId) &
                  c.userId.equals(user) &
                  c.projectId.equals(project),
            ))
            .getSingleOrNull();
    if (change == null) return _Outcome.done;
    final put =
        await (_db.select(_db.taskUploads)..where(
              (t) =>
                  t.id.equals(change.taskId) &
                  t.status.equalsValue(TaskUploadStatus.pending),
            ))
            .getSingleOrNull();
    // The server does not have the task yet.
    if (put != null) return _Outcome.done;
    final SyncTask task;
    try {
      final response = await _apiDio.patch<Map<String, dynamic>>(
        '/api/mobile/v1/projects/$project/tasks/${change.taskId}',
        data: taskEditBody(change),
      );
      task = SyncTask.fromJson(response.data!);
    } on DioException catch (e) {
      final status = _taskFailureOf(e);
      if (status == null) {
        await _retryLater(entry, 'offline');
        return _Outcome.offline;
      }
      if (_refused(status)) {
        await _db.transaction(() => _dropChange(change));
        return _Outcome.done;
      }
      await _retryLater(entry, '$status');
      return _Outcome.failed;
    }
    await _db.transaction(() async {
      await _storeTask(task);
      await _dropChange(change);
    });
    return _Outcome.done;
  }

  /// Deletes [sent] and its entry, unless the task was changed again meanwhile: the newer change
  /// goes with its entry. The content is compared too: `changed_at` is stored to the second, and
  /// a change in the same second must not go with the answer to the one before.
  Future<void> _dropChange(TaskChangeRow sent) async {
    final deleted =
        await (_db.delete(_db.taskChanges)..where(
              (c) =>
                  c.taskId.equals(sent.taskId) &
                  c.changedAt.equals(sent.changedAt) &
                  c.description.equalsNullable(sent.description) &
                  c.dueDate.equalsNullable(sent.dueDate) &
                  c.cancel.equals(sent.cancel),
            ))
            .go();
    if (deleted > 0) await _deleteEntry(OutboxKind.taskChange, sent.taskId);
  }

  /// Uploads the example photos of tasks the server has (ADR-0054 p. 5). Once uploaded, the file
  /// becomes the example of the task on this phone: it is not downloaded again.
  Future<bool> _sendTaskPhotos(String user, String project, bool manual) async {
    var ok = true;
    for (final entry in await _due(OutboxKind.taskPhoto, manual)) {
      switch (await _guard(entry, () => _sendTaskPhoto(entry, user, project))) {
        case _Outcome.done:
          break;
        case _Outcome.failed:
          ok = false;
        case _Outcome.offline:
          return false;
      }
    }
    return ok;
  }

  Future<_Outcome> _sendTaskPhoto(
    OutboxRow entry,
    String user,
    String project,
  ) async {
    final row =
        await (_db.select(_db.taskUploads)..where(
              (t) =>
                  t.id.equals(entry.entityId) &
                  t.userId.equals(user) &
                  t.projectId.equals(project) &
                  t.status.equalsValue(TaskUploadStatus.sent),
            ))
            .getSingleOrNull();
    if (row == null) return _Outcome.done;
    final path = row.examplePath;
    if (path == null) {
      await _db.transaction(() => _taskPhotoDone(row, null));
      return _Outcome.done;
    }
    final result = await _upload(
      path: path,
      size: row.exampleSizeBytes,
      sha256: row.exampleSha256,
      saveDigest: (size, sha256) =>
          (_db.update(
            _db.taskUploads,
          )..where((t) => t.id.equals(row.id))).write(
            TaskUploadsCompanion(
              exampleSizeBytes: Value(size),
              exampleSha256: Value(sha256),
            ),
          ),
      uploadUrl: (body) => _client
          .postApiMobileV1ProjectsProjectIdTasksTaskIdExamplePhotoUploadUrl(
            projectId: project,
            taskId: row.id,
            body: body,
          ),
      complete: (body) => _client
          .postApiMobileV1ProjectsProjectIdTasksTaskIdExamplePhotoComplete(
            projectId: project,
            taskId: row.id,
            body: body,
          ),
    );
    switch (result) {
      case _PhotoResult.done:
        final files = await _db.transaction(() => _taskPhotoDone(row, path));
        deleteFiles(files);
        return _Outcome.done;
      case _PhotoResult.offline:
        await _retryLater(entry, 'offline');
        return _Outcome.offline;
      case _PhotoResult.retry:
        await _retryLater(entry, _lastPhotoError);
        return _Outcome.failed;
      case _PhotoResult.reupload:
        if (entry.attempts + 1 >= maxPhotoReuploads) {
          await _db.transaction(() => _taskPhotoDone(row, null));
          deleteFiles([path]);
          return _Outcome.done;
        }
        await _retryLater(entry, _lastPhotoError);
        return _Outcome.failed;
      case _PhotoResult.rejected:
        // The task stays without its example: a hint, not data.
        await _db.transaction(() => _taskPhotoDone(row, null));
        deleteFiles([path]);
        return _Outcome.done;
    }
  }

  /// The example photo of [row] is settled: [uploaded] — its file, now the example of the task on
  /// this phone. Returns files to delete after the transaction.
  Future<List<String>> _taskPhotoDone(
    TaskUploadRow row,
    String? uploaded,
  ) async {
    await (_db.delete(_db.taskUploads)..where((t) => t.id.equals(row.id))).go();
    await _deleteEntry(OutboxKind.taskPhoto, row.id);
    if (uploaded == null) return const [];
    final updated =
        await (_db.update(_db.visitTasks)..where(
              (t) =>
                  t.id.equals(row.id) &
                  t.examplePhotoId.equalsNullable(row.examplePhotoId),
            ))
            .write(VisitTasksCompanion(examplePath: Value(uploaded)));
    return updated == 0 ? [uploaded] : const [];
  }

  Future<void> _queue(OutboxKind kind, String entityId) => _db
      .into(_db.outbox)
      .insert(
        OutboxCompanion.insert(
          kind: kind,
          entityId: entityId,
          createdAt: _clock().toUtc(),
        ),
        mode: InsertMode.insertOrIgnore,
      );

  /// Answers that refuse a task or its change for good: the body (400, 422), the state of the task
  /// (409), a task not the user's to set or change (403 that is not `AccessRevoked`, 404).
  static bool _refused(int status) =>
      status == 400 ||
      status == 403 ||
      status == 404 ||
      status == 409 ||
      status == 422;

  /// As [_failureOf], but a 403 is about this task — out of the user's team (ADR-0054 p. 1) —
  /// unless it revokes the access (ADR-0038).
  static int? _taskFailureOf(DioException e) {
    if (e.response?.statusCode == 403 &&
        !const {'user_deactivated', 'device_revoked'}.contains(_codeOf(e))) {
      return 403;
    }
    return _failureOf(e);
  }

  // --- Orders ---------------------------------------------------------------------------------

  /// Queued orders in the order they were queued (RFC-7 «Отправка», ADR-0139 p. 2). Each goes on
  /// its own: a refusal of one does not hold the others (scenario O-5).
  Future<bool> _sendOrders(String user, String project, bool manual) async {
    // A session that died mid-send left its mark: no send is in flight now.
    await _setState(SyncState.orderSending, null);
    var ok = true;
    for (final entry in await _due(OutboxKind.order, manual)) {
      switch (await _guard(entry, () => _sendOrder(entry, user, project))) {
        case _Outcome.done:
          break;
        case _Outcome.failed:
          ok = false;
        case _Outcome.offline:
          return false;
      }
    }
    return ok;
  }

  /// `PUT /orders/{uuid}` with the body frozen by «Send»: a repeat after a lost answer is the same
  /// order (spec §20 No. 19). While it is in flight, [SyncState.orderSending] names it, and «Back
  /// to draft» waits (RFC-7). The answer is the order as accepted: it goes to «Sent» at once and
  /// the draft goes (ADR-0132 p. 1).
  Future<_Outcome> _sendOrder(
    OutboxRow entry,
    String user,
    String project,
  ) async {
    final draft = await _db.transaction(() async {
      final row =
          await (_db.select(_db.orderDrafts)..where(
                (d) =>
                    d.id.equals(entry.entityId) &
                    d.status.equalsValue(OrderDraftStatus.queued),
              ))
              .getSingleOrNull();
      if (row == null) {
        // Taken back or gone: nothing to send.
        await _deleteEntry(OutboxKind.order, entry.entityId);
        return null;
      }
      // Another user's order waits for them to sign in again (ADR-0021 p. 8).
      if (row.userId != user || row.projectId != project) return null;
      await _setState(SyncState.orderSending, row.id);
      return row;
    });
    if (draft == null) return _Outcome.done;
    // The mark goes once the outcome is written, not before: «Back to draft» must not slip in
    // between the answer and its record (ADR-0139 p. 3).
    try {
      final SyncOrder order;
      try {
        final response = await _apiDio.put<Map<String, dynamic>>(
          '/api/mobile/v1/projects/$project/orders/${draft.id}',
          data: jsonDecode(draft.body!),
        );
        order = SyncOrder.fromJson(response.data!);
      } on DioException catch (e) {
        if (_unclear(e)) await _markAttempted(draft);
        final status = _orderFailureOf(e);
        if (status == null) {
          await _retryLater(entry, 'offline');
          return _Outcome.offline;
        }
        if (status == 409 && (draft.sendAttempted || _unclear(e))) {
          // The UUID is taken: by the order of the attempt whose answer was lost, sent again
          // after a change. It is on the server; the stream brings it, no second order.
          _ordersOnServer = true;
          await _retryLater(entry, 'on_server');
          return _Outcome.done;
        }
        if (status == 400 || status == 403 || status == 409 || status == 422) {
          await _rejectOrder(draft, _refusalOf(e, status, draft));
          return _Outcome.done;
        }
        await _retryLater(entry, '$status');
        return _Outcome.failed;
      }
      await _db.transaction(() async {
        await _storeOrders([order]);
        await _deleteEntry(OutboxKind.order, draft.id);
        await _setState(SyncState.orderSending, null);
      });
      return _Outcome.done;
    } finally {
      await _setState(SyncState.orderSending, null);
    }
  }

  /// The request may have reached the server: the answer timed out or broke off, or the server
  /// (or a proxy in front of it) failed. Not a connection that never opened (ADR-0139 p. 3).
  static bool _unclear(DioException e) => switch (e.type) {
    DioExceptionType.sendTimeout ||
    DioExceptionType.receiveTimeout ||
    DioExceptionType.unknown => true,
    DioExceptionType.badResponse => (e.response?.statusCode ?? 0) >= 500,
    _ => false,
  };

  /// The draft remembers an attempt whose outcome is unknown: taken back, it says the server may
  /// have the order (spec §12.1, ADR-0139 p. 9).
  Future<void> _markAttempted(OrderDraftRow draft) =>
      (_db.update(_db.orderDrafts)..where((d) => d.id.equals(draft.id))).write(
        const OrderDraftsCompanion(sendAttempted: Value(true)),
      );

  /// Accepted orders into «Sent»; a draft sent under the same UUID goes with its lines and outbox
  /// entry (RFC-7 «Отправлен»: the draft is deleted, the order comes in the stream `orders`). So
  /// an order the server accepted while its answer was lost also leaves the queue on the next
  /// pull (ADR-0139 p. 3).
  Future<void> _storeOrders(List<SyncOrder> orders, {int? generation}) async {
    if (orders.isEmpty) return;
    final ids = [for (final o in orders) o.id.toLowerCase()];
    await _db.batch((b) {
      for (final o in orders) {
        b.insert(
          _db.orders,
          OrdersCompanion.insert(
            id: o.id.toLowerCase(),
            number: o.number,
            outletId: o.outletId.toLowerCase(),
            visitId: Value(o.visitId?.toLowerCase()),
            acceptedAt: o.acceptedAt,
            record: jsonEncode(o.toJson()),
            fetchGeneration: generation == null
                ? const Value.absent()
                : Value(generation),
          ),
          mode: InsertMode.insertOrReplace,
        );
      }
    });
    final sent = await (_db.select(
      _db.orderDrafts,
    )..where((d) => d.id.lower().isIn(ids))).get();
    for (final d in sent) {
      await (_db.delete(_db.orderDraftLines)..where(
            (l) => l.userId.equals(d.userId) & l.outletId.equals(d.outletId),
          ))
          .go();
      await (_db.delete(_db.orderDrafts)..where(
            (r) => r.userId.equals(d.userId) & r.outletId.equals(d.outletId),
          ))
          .go();
      await _deleteEntry(OutboxKind.order, d.id);
    }
  }

  /// The server refused the order for good (spec §12.2): «Rejected» with the refusal; the content
  /// stays as it was, the next «Send» goes with a new UUID (RFC-7 «Состояния»).
  Future<void> _rejectOrder(OrderDraftRow draft, OrderRefusal refusal) =>
      _db.transaction(() async {
        await (_db.update(_db.orderDrafts)..where(
              (d) =>
                  d.id.equals(draft.id) &
                  d.status.equalsValue(OrderDraftStatus.queued),
            ))
            .write(
              OrderDraftsCompanion(
                status: const Value(OrderDraftStatus.rejected),
                rejection: Value(refusal.toJson()),
              ),
            );
        await _deleteEntry(OutboxKind.order, draft.id);
      });

  /// What a refusal says (ADR-0132 p. 4, 7): the top code of a 422 and its causes, the line
  /// number of a cause turned into the SKU of that line of the sent body; `orders_not_allowed`
  /// (403), `conflict` (409), `validation` (400, the body is not in the schema).
  static OrderRefusal _refusalOf(
    DioException e,
    int status,
    OrderDraftRow draft,
  ) {
    final code = _codeOf(e);
    switch (status) {
      case 403:
        return const OrderRefusal('orders_not_allowed');
      case 409:
        return const OrderRefusal('conflict');
      case 400:
        return const OrderRefusal('validation');
    }
    final lines = switch (jsonDecode(draft.body!)) {
      {'lines': final List<Object?> l} => l,
      _ => const <Object?>[],
    };
    final data = e.response?.data;
    final errors = data is Map ? data['errors'] : null;
    return OrderRefusal(code ?? 'validation', [
      if (errors is List)
        for (final raw in errors)
          if (raw is Map<String, Object?>)
            if (_tryFieldError(raw) case final error?)
              RefusalCause(
                field: error.field,
                productId: switch (error.line) {
                  final int i when i >= 0 && i < lines.length =>
                    switch (lines[i]) {
                      {'product_id': final String id} => id.toLowerCase(),
                      _ => null,
                    },
                  _ => null,
                },
                code: error.code,
              ),
    ]);
  }

  static OrderFieldError? _tryFieldError(Map<String, Object?> json) {
    try {
      return OrderFieldError.fromJson(json);
    } on Object {
      return null;
    }
  }

  /// As [_failureOf], but `403 orders_not_allowed` refuses this order, not the session (ADR-0132
  /// p. 7).
  static int? _orderFailureOf(DioException e) {
    if (e.response?.statusCode == 403 && _codeOf(e) == 'orders_not_allowed') {
      return 403;
    }
    return _failureOf(e);
  }

  // --- Example photos of tasks ----------------------------------------------------------------

  /// Downloads the example photos of the user's tasks still to do that are uploaded and not on
  /// the phone (ADR-0054 p. 5, ADR-0058 p. 5): a link for 15 minutes, then the file. A file is
  /// named by its task and photo: tasks do not share one, a new photo of a task is downloaded
  /// again, and so is a file gone from the disk. A task whose photo fails waits for the next
  /// session; no answer from the server ends the step.
  Future<void> _downloadExamples(String project) async {
    final dir = _examplesDirectory;
    final user = (await _db.loadSession())?.$1.id;
    if (dir == null || user == null) return;
    final tasks =
        await (_db.select(_db.visitTasks)..where(
              (t) =>
                  // A supervisor sees the example of a task they set (ADR-0058 p. 5).
                  (t.assigneeId.equals(user) | t.authorId.equals(user)) &
                  t.status.equalsValue(TaskStatus.open) &
                  t.expiresAt.isBiggerThanValue(_clock().toUtc()) &
                  t.examplePhotoUploaded.equals(true) &
                  t.examplePhotoId.isNotNull(),
            ))
            .get();
    for (final task in tasks) {
      final path = task.examplePath;
      if (path == _examplePath(dir, task) && File(path!).existsSync()) {
        continue;
      }
      try {
        if (!await _downloadExample(project, task, dir)) return;
      } on _Stop {
        rethrow;
      } catch (error, stack) {
        _report(error, stack);
      }
    }
  }

  /// False when no server answered.
  Future<bool> _downloadExample(
    String project,
    TaskRow task,
    Directory dir,
  ) async {
    final String url;
    try {
      url =
          (await _client.getApiMobileV1ProjectsProjectIdTasksTaskIdExamplePhoto(
            projectId: project,
            taskId: task.id,
          )).url;
    } on DioException catch (e) {
      return _failureOf(e) != null;
    }
    final Response<List<int>> response;
    try {
      response = await _storage.get<List<int>>(
        url,
        options: Options(responseType: ResponseType.bytes),
      );
    } on DioException catch (e) {
      return e.response != null;
    }
    final bytes = response.data;
    if (bytes == null || bytes.isEmpty) return true;
    await dir.create(recursive: true);
    final path = _examplePath(dir, task);
    // Whole or not at all: a killed app leaves only the part file, which the next one replaces.
    final part = File('$path.part');
    await part.writeAsBytes(bytes, flush: true);
    await part.rename(path);
    final updated =
        await (_db.update(_db.visitTasks)..where((t) => t.id.equals(task.id)))
            .write(VisitTasksCompanion(examplePath: Value(path)));
    if (updated == 0) {
      deleteFiles([path]);
    } else if (task.examplePath case final old? when old != path) {
      deleteFiles([old]);
    }
    return true;
  }

  String _examplePath(Directory dir, TaskRow task) =>
      '${dir.path}/${task.id}-${task.examplePhotoId}.jpg';

  // --- Outbox and state ---------------------------------------------------------------------

  /// Entries of [kind] in the order they were queued; automatic sessions take only those due.
  Future<List<OutboxRow>> _due(OutboxKind kind, bool manual) {
    final now = _clock().toUtc();
    return (_db.select(_db.outbox)
          ..where(
            (o) =>
                o.kind.equalsValue(kind) &
                (manual
                    ? const Constant(true)
                    : o.nextAttemptAt.isNull() |
                          o.nextAttemptAt.isSmallerOrEqualValue(now)),
          )
          ..orderBy([(o) => OrderingTerm.asc(o.id)]))
        .get();
  }

  Future<void> _retryLater(OutboxRow entry, String reason) async {
    final attempts = entry.attempts + 1;
    await (_db.update(_db.outbox)..where((o) => o.id.equals(entry.id))).write(
      OutboxCompanion(
        attempts: Value(attempts),
        nextAttemptAt: Value(_clock().toUtc().add(_backoff.after(attempts))),
        lastError: Value(reason),
      ),
    );
  }

  Future<void> _deleteEntry(OutboxKind kind, String entityId) => (_db.delete(
    _db.outbox,
  )..where((o) => o.kind.equalsValue(kind) & o.entityId.equals(entityId))).go();

  /// Accepted visits older than [visitRetention] with no photo left to send or rejected less than
  /// [rejectedRetention] ago (ADR-0021 p. 6); visits rejected more than [rejectedRetention] ago
  /// (ADR-0046, Г8). Their files go with them. Planned visits before yesterday: the server no
  /// longer changes them (ADR-0041 p. 1). Last prices out of [lastPriceDays]: no visit hints them
  /// (ADR-0072). Accepted orders out of [orderSyncDays] (ADR-0131 p. 6). Location points out of
  /// their limits (ADR-0124 p. 5).
  Future<void> _cleanup() async {
    final now = _clock();
    await trimLocationPoints(_db, now);
    final today = now.toLocal();
    final yesterday = DateTime(today.year, today.month, today.day - 1);
    await (_db.delete(
      _db.visitPlans,
    )..where((p) => p.date.isSmallerThanValue(_isoDay(yesterday)))).go();
    // A day of slack for time zones: the hint itself checks the window by the visit date.
    final oldest = DateTime(today.year, today.month, today.day - lastPriceDays);
    await (_db.delete(
      _db.lastPrices,
    )..where((p) => p.date.isSmallerThanValue(_isoDay(oldest)))).go();
    // Out of the window of the stream `orders`: the server no longer sends them (ADR-0131 p. 6).
    await (_db.delete(_db.orders)..where(
          (o) => o.acceptedAt.isSmallerThanValue(
            now.toUtc().subtract(const Duration(days: orderSyncDays)),
          ),
        ))
        .go();
    final taskFiles = await _db.transaction(
      () => _db.deleteTasks(
        _db.visitTasks.expiresAt.isSmallerThanValue(
              now.toUtc().subtract(taskRetention),
            ) &
            _db.visitTasks.id.isInQuery(_taskIdsInVisits()).not(),
      ),
    );
    deleteFiles(taskFiles);
    // Tasks the server refused: shown as long as a rejected visit (ADR-0059 p. 4).
    await (_db.delete(_db.taskUploads)..where(
          (t) =>
              t.status.equalsValue(TaskUploadStatus.rejected) &
              t.rejectedAt.isSmallerThanValue(
                now.toUtc().subtract(rejectedRetention),
              ),
        ))
        .go();
    final cutoff = now.toUtc().subtract(visitRetention);
    final rejectedCutoff = now.toUtc().subtract(rejectedRetention);
    final files = await _db.transaction(
      () async => [
        ...await _db.deleteVisits(
          (v) =>
              v.status.equalsValue(VisitStatus.accepted) &
              v.finishedAt.isSmallerThanValue(cutoff) &
              v.id
                  .isInQuery(
                    _db.visitsWithPhotosToKeep(rejectedBefore: rejectedCutoff),
                  )
                  .not(),
        ),
        ...await _db.deleteVisits(
          (v) =>
              v.status.equalsValue(VisitStatus.rejected) &
              v.rejectedAt.isSmallerThanValue(rejectedCutoff) &
              // A rejected correction keeps the photos the server awaits from the accepted
              // revision until they are sent (ADR-0047 p. 2).
              v.id
                  .isInQuery(
                    _db.selectOnly(_db.photos)
                      ..addColumns([_db.photos.visitId])
                      ..where(
                        _db.photos.status.equalsValue(PhotoStatus.pending) &
                            _db.photos.awaited.equals(true),
                      ),
                  )
                  .not(),
        ),
      ],
    );
    deleteFiles(files);
  }

  Future<String?> _state(String key) async => (await (_db.select(
    _db.syncState,
  )..where((s) => s.key.equals(key))).getSingleOrNull())?.value;

  Future<void> _setState(String key, String? value) => _db
      .into(_db.syncState)
      .insertOnConflictUpdate(
        SyncStateCompanion.insert(key: key, value: Value(value)),
      );

  /// `X-Device-Time` (ADR-0017 p. 6): RFC 3339 in UTC.
  String _deviceTime() => _clock().toUtc().toIso8601String();

  /// The HTTP status of a failed request, or null when no server answered. Throws [_Stop] when the
  /// session has to end: the refresh was rejected (401) or access is denied (403).
  static int? _failureOf(DioException e) {
    if (e.error is SessionExpiredException) throw const _Stop(noAccess: false);
    final status = e.response?.statusCode;
    if (status == 401) throw const _Stop(noAccess: false);
    if (status == 403) throw const _Stop(noAccess: true);
    return status;
  }

  static String? _codeOf(DioException e) {
    final data = e.response?.data;
    final code = data is Map ? data['code'] : null;
    return code is String ? code : null;
  }

  // --- Status -------------------------------------------------------------------------------

  /// The sync indicator of the signed-in user, updated as the database changes.
  Stream<SyncStatus> watchStatus() {
    final counts = _db
        .customSelect(
          _statusQuery,
          readsFrom: {
            _db.users,
            _db.visits,
            _db.photos,
            _db.outbox,
            _db.syncState,
            _db.taskUploads,
            _db.taskChanges,
            _db.orderDrafts,
          },
        )
        .watchSingle();
    late StreamController<SyncStatus> controller;
    StreamSubscription<QueryRow>? rows;
    StreamSubscription<bool>? running;
    SyncStatus? last;
    void emit(SyncStatus status) {
      last = status;
      controller.add(status.copyWith(running: _isRunning));
    }

    controller = StreamController<SyncStatus>(
      onListen: () {
        rows = counts.listen(
          (row) => emit(_statusOf(row)),
          onError: controller.addError,
        );
        running = _running.stream.listen((_) {
          final status = last;
          if (status != null) emit(status);
        });
      },
      onCancel: () async {
        await rows?.cancel();
        await running?.cancel();
      },
    );
    return controller.stream;
  }

  /// The worker closed «Update available» for [version]: not shown again until a newer one is
  /// released (ADR-0069 p. 6).
  Future<void> dismissAppUpdate(String version) => _db
      .into(_db.syncState)
      .insertOnConflictUpdate(
        SyncStateCompanion.insert(
          key: SyncState.dismissedAppVersion,
          value: Value(version),
        ),
      );

  static const _statusQuery =
      '''
SELECT
  (SELECT count(*) FROM outbox o JOIN visits v ON v.id = o.entity_id
     WHERE o.kind = 'visit' AND v.user_id = (SELECT id FROM users)) AS pending_visits,
  (SELECT count(*) FROM outbox o JOIN photos p ON p.id = o.entity_id
     JOIN visits v ON v.id = p.visit_id
     WHERE o.kind = 'photo' AND v.user_id = (SELECT id FROM users)) AS pending_photos,
  (SELECT count(*) FROM visits v
     WHERE v.status = 'rejected' AND v.user_id = (SELECT id FROM users)) AS rejected_visits,
  (SELECT count(*) FROM photos p JOIN visits v ON v.id = p.visit_id
     WHERE p.status = 'rejected' AND v.user_id = (SELECT id FROM users)) AS rejected_photos,
  (SELECT value FROM sync_state WHERE key = 'sync.last_success_at') AS last_success_at,
  (SELECT value FROM sync_state WHERE key = 'sync.no_access') AS no_access,
  (SELECT value FROM sync_state WHERE key = 'config.update_required') AS update_required,
  (SELECT value FROM sync_state WHERE key = 'auth.upload_until') AS upload_until,
  (SELECT value FROM sync_state WHERE key = 'app.min_version') AS min_app_version,
  (SELECT value FROM sync_state WHERE key = 'app.latest_version') AS latest_app_version,
  (SELECT value FROM sync_state WHERE key = 'app.update_dismissed') AS dismissed_app_version,
  (SELECT count(*) FROM visits v
     WHERE v.status = 'draft' AND v.user_id = (SELECT id FROM users)) AS draft_visits,
  $_pendingTasksQuery AS pending_tasks,
  $_pendingOrdersQuery AS pending_orders,
  (SELECT count(*) FROM order_drafts d
     WHERE d.status != 'queued' AND d.user_id = (SELECT id FROM users)) AS order_drafts
''';

  SyncStatus _statusOf(QueryRow row) {
    final last = row.read<String?>('last_success_at');
    final until = row.read<String?>('upload_until');
    final minimum = row.read<String?>('min_app_version');
    final outdated = isOutdated(_appVersion, minimum);
    final latest = row.read<String?>('latest_app_version');
    // A required update says more than «Update available» (ADR-0069 p. 6: not older than the
    // minimum).
    final available =
        !outdated &&
        isOutdated(_appVersion, latest) &&
        row.read<String?>('dismissed_app_version') != latest;
    return SyncStatus(
      pendingVisits: row.read<int>('pending_visits'),
      pendingPhotos: row.read<int>('pending_photos'),
      rejectedVisits: row.read<int>('rejected_visits'),
      rejectedPhotos: row.read<int>('rejected_photos'),
      lastSuccessAt: last == null ? null : DateTime.parse(last),
      noAccess: row.read<String?>('no_access') == 'true',
      configUpdateRequired: row.read<String?>('update_required') != null,
      uploadUntil: until == null ? null : DateTime.tryParse(until),
      requiredAppVersion: outdated ? minimum : null,
      installedAppVersion: outdated ? _appVersion : null,
      availableAppVersion: available ? latest : null,
      visitInProgress: row.read<int>('draft_visits') > 0,
      pendingTasks: row.read<int>('pending_tasks'),
      pendingOrders: row.read<int>('pending_orders'),
      orderDrafts: row.read<int>('order_drafts'),
    );
  }

  /// Closed by [dispose]: what a session still running does after it is not an error of the sync.
  bool _disposed = false;

  /// Reports an unexpected error of a session; none after [dispose]: a host app took OctoSFA off
  /// the screen (ADR-0145 p. 2) and closed the database and the clients under that session, which
  /// then fails for that reason only. The outbox stays and goes with the next session.
  void _report(Object error, StackTrace stack) {
    if (!_disposed) _onError?.call(error, stack);
  }

  Future<void> dispose() {
    _disposed = true;
    return _running.close();
  }
}

class _Request {
  const _Request({required this.upOnly, required this.manual});

  final bool upOnly;
  final bool manual;

  _Request merge(_Request other) =>
      _Request(upOnly: upOnly && other.upOnly, manual: manual || other.manual);
}

/// The server refused a batch of location points as not in the schema (400): the batch is dropped
/// and reported, without coordinates (ADR-0124 p. 6).
class LocationBatchRefused implements Exception {
  const LocationBatchRefused(this.points);

  final int points;

  @override
  String toString() => 'LocationBatchRefused: $points points dropped after 400';
}

/// Ends the session: no point sending more (ADR-0021 p. 2).
class _Stop implements Exception {
  const _Stop({required this.noAccess});

  final bool noAccess;
}

enum _PhotoResult { done, offline, retry, reupload, rejected }

/// What one outbox entry did to its phase.
enum _Outcome {
  /// Confirmed or rejected for good: the entry is gone.
  done,

  /// Waits for its retry time; the phase goes on.
  failed,

  /// No server answer: the phase ends.
  offline,
}

/// What [SyncService._pull] needs of a stream page of any type.
class _Page {
  const _Page(this.count, this.hasMore, this.scopeChanged);

  final int count;
  final bool hasMore;
  final bool scopeChanged;

  static _Page? of(Object? page) => switch (page) {
    SyncOutletsPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    SyncProductsPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    SyncProductListsPage p => _Page(
      p.records.length,
      p.hasMore,
      p.scopeChanged,
    ),
    SyncOutletAssortmentPage p => _Page(
      p.records.length,
      p.hasMore,
      p.scopeChanged,
    ),
    SyncPlansPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    SyncTasksPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    SyncTeamPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    SyncLastPricesPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    SyncProductGroupsPage p => _Page(
      p.records.length,
      p.hasMore,
      p.scopeChanged,
    ),
    SyncPriceListsPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    SyncPricesPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    SyncWarehousesPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    SyncStockPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    SyncOutletOrderDataPage p => _Page(
      p.records.length,
      p.hasMore,
      p.scopeChanged,
    ),
    SyncOrdersPage p => _Page(p.records.length, p.hasMore, p.scopeChanged),
    _ => null,
  };
}

/// Tasks of the signed-in user waiting in the outbox: set, changed, example photos (ADR-0059).
const _pendingTasksQuery = '''
(SELECT count(*) FROM outbox o WHERE
     (o.kind IN ('task', 'taskPhoto')
       AND o.entity_id IN (SELECT id FROM task_uploads WHERE user_id = (SELECT id FROM users)))
  OR (o.kind = 'taskChange'
       AND o.entity_id IN (SELECT task_id FROM task_changes WHERE user_id = (SELECT id FROM users))))''';

/// Orders of the signed-in user queued in the outbox (ADR-0139 p. 6).
const _pendingOrdersQuery = '''
(SELECT count(*) FROM outbox o JOIN order_drafts d ON d.id = o.entity_id
   WHERE o.kind = 'order' AND d.user_id = (SELECT id FROM users))''';

/// The body of `PUT /tasks/{uuid}` (ADR-0054 p. 2): the generated model, with `due_date` as the
/// calendar date the API takes — the generator turns `format: date` into a date-time (ADR-0059
/// p. 6) — and without an absent example.
Map<String, Object?> taskUploadBody(TaskUploadRow row) {
  final body = TaskUploadInput(
    assigneeId: row.assigneeId,
    outletId: row.outletId,
    dueDate: DateTime.parse(row.dueDate),
    description: row.description,
    photoRequired: row.photoRequired,
    examplePhotoId: row.examplePhotoId,
  ).toJson();
  body['due_date'] = row.dueDate;
  body.removeWhere((_, value) => value == null);
  return body;
}

/// The body of `PATCH /tasks/{uuid}`: only what changed (ADR-0054 p. 3), the due date as a
/// calendar date (ADR-0059 p. 6).
Map<String, Object?> taskEditBody(TaskChangeRow change) {
  final body = TaskEditInput(
    description: change.description,
    status: change.cancel ? TaskEditInputStatus.cancelled : null,
  ).toJson();
  body['due_date'] = change.dueDate;
  body.removeWhere((_, value) => value == null);
  return body;
}

/// `YYYY-MM-DD` of the local date of [day].
String _isoDay(DateTime day) =>
    '${day.year.toString().padLeft(4, '0')}-'
    '${day.month.toString().padLeft(2, '0')}-'
    '${day.day.toString().padLeft(2, '0')}';

/// The upper bound of `duration_seconds` in the mobile API: 7 days (ADR-0047 p. 3).
const maxVisitDurationSeconds = 604800;

/// `duration_seconds` of a visit counted [ms] milliseconds, capped at [maxVisitDurationSeconds]:
/// a draft forgotten for a week and cancelled then is still accepted, with the longest duration
/// the API takes (ADR-0047 p. 3). Null — not counted.
int? durationSeconds(int? ms) =>
    ms == null ? null : math.min(ms ~/ 1000, maxVisitDurationSeconds);
