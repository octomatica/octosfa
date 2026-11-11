import 'dart:async';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/sync/app_version.dart';
import 'package:sfa/sync/backoff.dart';
import 'package:sfa/sync/process_ports.dart';
import 'package:sfa/sync/sync_service.dart';

import 'fake_api.dart';

const pullPath = '/api/mobile/v1/projects/$projectId/sync/pull';

String configPath(int version) =>
    '/api/mobile/v1/projects/$projectId/config/$version';

String visitPath(String id) => '/api/mobile/v1/projects/$projectId/visits/$id';

String uploadUrlPath(String id) =>
    '/api/mobile/v1/projects/$projectId/photos/$id/upload-url';

String completePath(String id) =>
    '/api/mobile/v1/projects/$projectId/photos/$id/complete';

const outletId = '33333333-3333-4333-8333-333333333333';

/// Jitter in the middle: [Backoff] gives exactly its steps.
class MidRandom implements Random {
  @override
  double nextDouble() => 0.5;

  @override
  bool nextBool() => false;

  @override
  int nextInt(int max) => 0;
}

/// A storage PUT seen by [FakeStorage].
class StoredPut {
  StoredPut(this.url, this.headers, this.bytes);

  final String url;
  final Map<String, dynamic> headers;
  final List<int> bytes;
}

/// The photo storage of presigned URLs: answers [status] or fails without an answer (status 0).
/// A `GET` gives the bytes of [objects] by URL, 404 for others.
class FakeStorage implements HttpClientAdapter {
  int status = 200;
  final List<StoredPut> puts = [];
  final Map<String, List<int>> objects = {};
  final List<String> gets = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    if (options.method == 'GET') {
      final url = options.uri.toString();
      gets.add(url);
      if (status == 0) {
        throw DioException.connectionError(
          requestOptions: options,
          reason: 'offline',
          error: const SocketException('offline'),
        );
      }
      final object = objects[url];
      return object == null
          ? ResponseBody.fromString('', 404)
          : ResponseBody.fromBytes(Uint8List.fromList(object), 200);
    }
    final bytes = requestStream == null
        ? <int>[]
        : await requestStream.expand((chunk) => chunk).toList();
    puts.add(StoredPut(options.uri.toString(), options.headers, bytes));
    if (status == 0) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'offline',
        error: const SocketException('offline'),
      );
    }
    return ResponseBody.fromString('', status);
  }

  @override
  void close({bool force = false}) {}
}

Map<String, Object?> outletJson(String id, {String name = 'Shop'}) => {
  'id': id,
  'external_code': 'EXT-$id',
  'name': name,
  'public_name': null,
  'address': null,
  'city': 'Warsaw',
  'region': null,
  'chain': null,
  'channel': null,
  'latitude': 52.2,
  'longitude': 21.0,
  'geofence_radius_m': 100,
  'timezone': 'Europe/Warsaw',
  'attributes': {'format': 'big'},
  'active': true,
  'own': true,
};

/// `settings` of a pull response (ADR-0031 п. 8, ADR-0041 п. 4).
Map<String, Object?> pullSettings({
  bool markRest = false,
  bool priceHint = false,
}) => {
  'mark_rest_on_shelf': markRest,
  'edit_window_hours': 0,
  'sync_reminder_time': '19:00',
  'cancel_reasons': [
    {'key': 'outlet_closed', 'name': 'Outlet closed', 'active': true},
  ],
  'price_hint': priceHint,
  'messenger_enabled': false,
  'location_log_enabled': false,
  'timezone': 'Europe/Warsaw',
  'orders': {
    'enabled': false,
    'allow_price_list_edit': false,
    'allow_warehouse_edit': true,
    'discount_edit': false,
    'delivery_type_enabled': false,
    'promo_enabled': false,
    'vat_rate': null,
  },
};

Map<String, Object?> pullBody({
  int? configVersion,
  List<Map<String, Object?>> records = const [],
  String? cursor = 'c1',
  bool hasMore = false,
  bool scopeChanged = false,
}) => {
  'config_version': configVersion,
  'settings': pullSettings(),
  'streams': {
    'outlets': {
      'records': records,
      'next_cursor': cursor,
      'has_more': hasMore,
      'scope_changed': scopeChanged,
    },
  },
};

/// Signed-in auth stack with a [SyncService] over fakes, a visit store and a photo directory.
class SyncHarness {
  SyncHarness._(
    this.auth,
    this.storage,
    this.sync,
    this.visits,
    this.dir,
    this.errors,
  );

  /// [lock] is shared by the sign-in and the sync, as in the app (ADR-0022 p. 3).
  ///
  /// [appVersion]: the app tells its version and keeps the minimum of the answers (ADR-0044).
  static Future<SyncHarness> create(
    Directory dir, {
    SessionLock? lock,
    String? appVersion,
  }) async {
    final errors = <Object>[];
    final auth = await AuthHarness.create(directory: dir, lock: lock);
    if (appVersion != null) {
      auth.apiDio.interceptors.insert(
        0,
        AppVersionInterceptor.storing(
          appVersion,
          auth.database,
          onStoreError: (error, _) => errors.add(error),
        ),
      );
    }
    auth.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
    auth.api.routes[refreshPath] = (_, _) =>
        FakeReply(200, tokensBody('access-2', 'refresh-2'));
    await auth.auth.login('field@example.test', 'secret');
    final storage = FakeStorage();
    final storageDio = Dio()..httpClientAdapter = storage;
    final sync = SyncService(
      database: auth.database,
      api: auth.apiDio,
      storage: storageDio,
      clock: auth.clock.call,
      backoff: Backoff(MidRandom()),
      onError: (error, _) => errors.add(error),
      lock: lock,
      appVersion: appVersion,
      examplesDirectory: Directory('${dir.path}/task_examples'),
    );
    return SyncHarness._(
      auth,
      storage,
      sync,
      VisitStore(auth.database, clock: auth.clock.call),
      dir,
      errors,
    );
  }

  final AuthHarness auth;
  final FakeStorage storage;
  final SyncService sync;
  final VisitStore visits;
  final Directory dir;

  /// Unexpected errors the sync reported; tests expect none unless they provoke one.
  final List<Object> errors;

  FakeApi get api => auth.api;
  AppDatabase get db => auth.database;
  TestClock get clock => auth.clock;

  /// Paths of requests in order, without the auth ones.
  List<String> get paths => [
    for (final r in api.requests)
      if (r.path != loginPath && r.path != refreshPath) r.path,
  ];

  /// A finished visit of the signed-in user with [photos] photo files.
  Future<List<String>> addVisit(
    String id, {
    int photos = 0,
    String user = userId,
    DateTime? finishedAt,
  }) async {
    final at = finishedAt ?? clock.now;
    await visits.createDraft(
      id: id,
      userId: user,
      projectId: projectId,
      outletId: outletId,
      configVersion: 1,
      templateKey: 'slice1_visit',
      startedAt: at.subtract(const Duration(minutes: 20)),
      start: const GeoPoint(52.2, 21.0, 8),
    );
    await visits.saveAnswer(id, 'shelf_ok', true);
    final ids = <String>[];
    for (var i = 0; i < photos; i++) {
      final photoId = '$id-p$i';
      final file = File('${dir.path}/$photoId.jpg')
        ..writeAsBytesSync(List.filled(100 + i, i));
      await visits.addPhoto(
        id: photoId,
        visitId: id,
        questionKey: 'shelf_photo_before',
        filePath: file.path,
        takenAt: at.subtract(const Duration(minutes: 10)),
        source: 'camera',
      );
      ids.add(photoId);
    }
    await visits.complete(id, finishedAt: at);
    return ids;
  }

  Future<VisitRow> visit(String id) =>
      (db.select(db.visits)..where((v) => v.id.equals(id))).getSingle();

  Future<PhotoRow> photo(String id) =>
      (db.select(db.photos)..where((p) => p.id.equals(id))).getSingle();

  Future<List<OutboxRow>> outbox() => db.select(db.outbox).get();

  Future<String?> state(String key) async => (await (db.select(
    db.syncState,
  )..where((s) => s.key.equals(key))).getSingleOrNull())?.value;

  Future<void> dispose() async {
    await sync.dispose();
    await auth.dispose();
  }
}
