// Integration tests of task 1.8 on a device or emulator against the API and MinIO in containers
// (integration_test/stack.sh): a day offline, a break at every step of a session, retries, photos
// after their visit. Scenarios S1-M1, S1-M2, S1-5.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/sync_test.dart --dart-define-from-file=integration_test/stack.json
import 'dart:io';
import 'dart:math';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/api/generated/export.dart';
import 'package:sfa/api/http.dart';
import 'package:sfa/auth/auth_interceptor.dart';
import 'package:sfa/auth/auth_repository.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/features/visit/start_visit.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/device/device_registration.dart';
import 'package:sfa/security/secure_store.dart';
import 'package:sfa/sync/sync_service.dart';
import 'package:uuid/uuid.dart';

import '../test/helpers/field_harness.dart';

const apiBaseUrl = String.fromEnvironment('API_BASE_URL');
const fieldWorker = String.fromEnvironment('E2E_FIELD_EMAIL');
const password = String.fromEnvironment('E2E_PASSWORD');
const outletId = String.fromEnvironment('E2E_OUTLET_ID');

/// Where a request fails: before it reaches the server, or after (the answer is lost).
enum Break { request, answer }

/// Passes requests to the real network, failing the ones [rule] picks like a dropped connection.
class FlakyNetwork implements HttpClientAdapter {
  FlakyNetwork(this._inner);

  final HttpClientAdapter _inner;
  Break? Function(RequestOptions request)? rule;
  final List<String> log = [];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final fault = rule?.call(options);
    log.add('${options.method} ${options.uri.path}');
    if (fault == Break.request) throw _dropped(options);
    final response = await _inner.fetch(options, requestStream, cancelFuture);
    if (fault == Break.answer) {
      await response.stream.drain<void>();
      throw _dropped(options);
    }
    return response;
  }

  static DioException _dropped(RequestOptions options) =>
      DioException.connectionError(
        requestOptions: options,
        reason: 'dropped by the test',
        error: const SocketException('dropped by the test'),
      );

  @override
  void close({bool force = false}) => _inner.close(force: force);
}

class _Device implements DeviceRegistrationSource {
  @override
  Future<DeviceRegistrationInput> read() async => deviceRegistration(
    deviceId: 'sync-it-${const Uuid().v4()}',
    model: 'Integration',
    osVersion: 'test',
    appVersion: '1.0.0+1',
  );
}

/// The app's sync stack over the real API, with breakable networks.
class Stack {
  Stack._(
    this.db,
    this.auth,
    this.api,
    this.storage,
    this.sync,
    this.visits,
    this.dir,
  );

  static Future<Stack> create() async {
    // In-memory secrets: the app's own Keychain/Keystore entries of app_test stay untouched.
    FlutterSecureStorage.setMockInitialValues({});
    final dir = Directory.systemTemp.createTempSync('sfa_sync_it');
    final random = Random.secure();
    final key = List.generate(
      32,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
    final db = await AppDatabase.open(File('${dir.path}/sfa.db'), key);
    final store = SecureStore(const FlutterSecureStorage());
    final auth = AuthRepository(
      api: FallbackClient(createDio(apiBaseUrl)),
      store: store,
      database: db,
      device: _Device(),
    );
    final apiDio = createDio(apiBaseUrl);
    final api = FlakyNetwork(apiDio.httpClientAdapter);
    apiDio.httpClientAdapter = api;
    apiDio.interceptors.add(AuthInterceptor(auth, apiDio));
    final storageDio = Dio();
    final storage = FlakyNetwork(storageDio.httpClientAdapter);
    storageDio.httpClientAdapter = storage;
    final sync = SyncService(
      database: db,
      api: apiDio,
      storage: storageDio,
      onError: (error, stack) => fail('sync error: $error\n$stack'),
    );
    await auth.login(fieldWorker, password);
    return Stack._(db, auth, api, storage, sync, VisitStore(db), dir);
  }

  final AppDatabase db;
  final AuthRepository auth;
  final FlakyNetwork api;
  final FlakyNetwork storage;
  final SyncService sync;
  final VisitStore visits;
  final Directory dir;

  /// A finished, valid visit of config version 1 (slice1_visit) with two photos; returns the visit
  /// and its first photo.
  Future<(String, String)> finishVisit() async {
    final session = (await db.loadSession())!;
    final visitId = const Uuid().v4();
    final photoId = const Uuid().v4();
    final now = DateTime.now();
    await visits.createDraft(
      id: visitId,
      userId: session.$1.id,
      projectId: session.$2.id,
      outletId: outletId,
      configVersion: 1,
      templateKey: 'slice1_visit',
      startedAt: now.subtract(const Duration(minutes: 15)),
      start: const GeoPoint(52.23, 21.01, 10),
    );
    // The required blocks of slice1_visit: «before» and «after» photos, the display check.
    final afterId = const Uuid().v4();
    for (final (id, question) in [
      (photoId, 'shelf_photo_before'),
      (afterId, 'shelf_photo_after'),
    ]) {
      final file = File('${dir.path}/$id.jpg')
        ..writeAsBytesSync(List.generate(30000, (i) => i % 251));
      await visits.addPhoto(
        id: id,
        visitId: visitId,
        questionKey: question,
        filePath: file.path,
        takenAt: now.subtract(const Duration(minutes: 10)),
        source: 'camera',
      );
      await visits.saveAnswer(visitId, question, [id]);
    }
    await visits.saveAnswer(visitId, 'display_ok', true);
    await visits.complete(visitId, finishedAt: now);
    return (visitId, photoId);
  }

  Future<VisitRow> visit(String id) =>
      (db.select(db.visits)..where((v) => v.id.equals(id))).getSingle();

  Future<PhotoRow> photo(String id) =>
      (db.select(db.photos)..where((p) => p.id.equals(id))).getSingle();

  Future<int> outboxSize() async => (await db.select(db.outbox).get()).length;

  Future<void> dispose() async {
    await sync.dispose();
    await auth.dispose();
    await db.close();
    dir.deleteSync(recursive: true);
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Stack stack;

  setUp(() async => stack = await Stack.create());
  tearDown(() => stack.dispose());

  test(
    'S1-M1: pull, then the visit, then its photo; outlets and config arrive',
    () async {
      final (visitId, photoId) = await stack.finishVisit();

      await stack.sync.sync();

      final log = [
        for (final line in stack.api.log)
          line.replaceAll(RegExp(r'[0-9a-f-]{36}'), '<id>'),
      ];
      expect(log, [
        'POST /api/mobile/v1/projects/<id>/sync/pull',
        'GET /api/mobile/v1/projects/<id>/config/1',
        'PUT /api/mobile/v1/projects/<id>/visits/<id>',
        for (var i = 0; i < 2; i++) ...[
          'POST /api/mobile/v1/projects/<id>/photos/<id>/upload-url',
          'POST /api/mobile/v1/projects/<id>/photos/<id>/complete',
        ],
      ]);
      expect(stack.storage.log, [startsWith('PUT '), startsWith('PUT ')]);
      final outlets = await stack.db.select(stack.db.outlets).get();
      expect(outlets.single.id, outletId);
      expect(
        await stack.db.select(stack.db.configVersions).get(),
        hasLength(1),
      );
      expect((await stack.visit(visitId)).status, VisitStatus.accepted);
      final photo = await stack.photo(photoId);
      expect(photo.status, PhotoStatus.uploaded);
      expect(File(photo.filePath).existsSync(), isFalse);
      expect(await stack.outboxSize(), 0);
    },
  );

  test('2.11, S2-M1: SKU arrive by pull; a visit with a per_product block reaches the server with '
      'its snapshot and context', () async {
    await stack.sync.sync();

    expect(await stack.db.select(stack.db.products).get(), hasLength(2));
    final data = FieldData(stack.db);
    expect(await data.skuComplete(1), isTrue);
    final items = (await data.assortment('it_core', outletId))!;
    expect(
      [for (final i in items) i.name],
      ['Integration Cola', 'Integration Juice'],
    );

    // The start as the outlet card makes it: the snapshot in the visit-creation transaction.
    final stored = (await stack.db.loadSession())!;
    final work = fieldWork(
      stack.db,
      stack.dir,
      location: FakeLocation(),
      camera: FakeCamera(stack.dir),
    );
    final config = (await data.currentConfig(stored.$2.id))!;
    final visitId = await startVisit(
      work,
      session: Session(user: stored.$1, project: stored.$2),
      outlet: (await data.outlet(outletId))!,
      config: config,
      template: config.config.templates.firstWhere((t) => t.key == 'sku_visit'),
    );
    expect(
      await (stack.db.select(
        stack.db.visitProducts,
      )..where((p) => p.visitId.equals(visitId))).get(),
      hasLength(2),
    );
    final now = DateTime.now();
    await stack.visits.complete(visitId, finishedAt: now);
    stack.api.log.clear();

    await stack.sync.sync(upOnly: true);

    expect((await stack.visit(visitId)).status, VisitStatus.accepted);
  });

  test('S1-5: a day without network keeps everything; the first session with network sends it', () async {
    stack.api.rule = (_) => Break.request;
    stack.storage.rule = (_) => Break.request;
    final first = await stack.finishVisit();
    final second = await stack.finishVisit();

    await stack.sync.sync();
    await stack.sync.sync(manual: true);

    expect(await stack.outboxSize(), 6);
    for (final (_, photoId) in [first, second]) {
      expect(File((await stack.photo(photoId)).filePath).existsSync(), isTrue);
    }

    stack.api.rule = null;
    stack.storage.rule = null;
    await stack.sync.sync(manual: true);

    for (final (visitId, photoId) in [first, second]) {
      expect((await stack.visit(visitId)).status, VisitStatus.accepted);
      expect((await stack.photo(photoId)).status, PhotoStatus.uploaded);
    }
    expect(await stack.outboxSize(), 0);
  });

  // S1-M2: a break at every step, before the server and after it; the next session completes
  // without loss or duplicates (the API answers a repeat as a repeat).
  final steps = <String, bool Function(RequestOptions)>{
    'pull': (r) => r.path.endsWith('/sync/pull'),
    'config': (r) => r.path.contains('/config/'),
    'visit': (r) => r.path.contains('/visits/'),
    'upload-url': (r) => r.path.endsWith('/upload-url'),
    'complete': (r) => r.path.endsWith('/complete'),
  };
  for (final MapEntry(key: step, value: matches) in steps.entries) {
    for (final fault in Break.values) {
      test('S1-M2: break at $step (${fault.name}) loses nothing', () async {
        final (visitId, photoId) = await stack.finishVisit();
        stack.api.rule = (r) => matches(r) ? fault : null;

        await stack.sync.sync();

        final photo = await stack.photo(photoId);
        if (photo.status != PhotoStatus.uploaded) {
          expect(File(photo.filePath).existsSync(), isTrue);
          expect(await stack.outboxSize(), greaterThan(0));
        }
        stack.api.rule = null;
        await stack.sync.sync(manual: true);

        expect((await stack.visit(visitId)).status, VisitStatus.accepted);
        expect((await stack.photo(photoId)).status, PhotoStatus.uploaded);
        expect(await stack.outboxSize(), 0);
        expect(await stack.db.select(stack.db.outlets).get(), hasLength(1));
      });
    }
  }

  for (final fault in Break.values) {
    test(
      'S1-M2: break at the storage PUT (${fault.name}) uploads again',
      () async {
        final (visitId, photoId) = await stack.finishVisit();
        stack.storage.rule = (_) => fault;

        await stack.sync.sync();

        expect((await stack.visit(visitId)).status, VisitStatus.accepted);
        expect((await stack.photo(photoId)).status, PhotoStatus.pending);
        stack.storage.rule = null;
        await stack.sync.sync(manual: true);

        expect((await stack.photo(photoId)).status, PhotoStatus.uploaded);
        expect(await stack.outboxSize(), 0);
      },
    );
  }

  test(
    'a visit that the server rejects stays on the device with its photo',
    () async {
      final (visitId, photoId) = await stack.finishVisit();
      // An answer to an unknown question: 422 invalid_answers.
      await (stack.db.update(stack.db.answers)..where(
            (a) =>
                a.visitId.equals(visitId) & a.questionKey.equals('display_ok'),
          ))
          .write(
            const AnswersCompanion(questionKey: Value('no_such_question')),
          );

      await stack.sync.sync();

      final visit = await stack.visit(visitId);
      expect(visit.status, VisitStatus.rejected);
      expect(visit.rejection, 'invalid_answers');
      final photo = await stack.photo(photoId);
      expect(photo.status, PhotoStatus.rejected);
      expect(File(photo.filePath).existsSync(), isTrue);
      expect(await stack.outboxSize(), 0);
    },
  );
}
