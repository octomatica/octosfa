// The app's sync stack over the real API of integration_test/stack.sh, for sync_test.dart (task 1.8),
// resilience_test.dart (task 3.14) and the task tests of slice 4, field_task_test.dart with two
// phones side by side among them: networks that break where a test says, an app that can be
// killed in the middle of a request and started again over the same files, and a view of what the
// server stored (admin API under the project admin of the stand).
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/api/generated/export.dart';
import 'package:sfa/api/http.dart';
import 'package:sfa/auth/auth_interceptor.dart';
import 'package:sfa/auth/auth_repository.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/device/device_registration.dart';
import 'package:sfa/device/monotonic_clock.dart';
import 'package:sfa/features/visit/visit_context.dart' show loadTimeZones;
import 'package:sfa/security/secure_store.dart';
import 'package:sfa/sync/sync_service.dart';
import 'package:timezone/timezone.dart' as tz;
import 'package:uuid/uuid.dart';

const apiBaseUrl = String.fromEnvironment('SFA_API_BASE_URL');
const fieldWorker = String.fromEnvironment('E2E_FIELD_EMAIL');
const password = String.fromEnvironment('E2E_PASSWORD');
const outletId = String.fromEnvironment('E2E_OUTLET_ID');
const projectAdmin = String.fromEnvironment('E2E_ADMIN_EMAIL');

/// Waits, a few minutes at most, until midnight at the outlet of the stand (Europe/Warsaw,
/// stack.sh) is far enough on both sides: a visit started a minute ago (resilience_test.dart) and its correction
/// within the next 5 minutes fall on one local day, inside the edit window of the server (ADR-0040
/// p. 3, `edit_window_hours` 0), and a task due today stays due when the visit starts.
Future<void> awayFromMidnight() async {
  const before = Duration(minutes: 5);
  const after = Duration(minutes: 2);
  loadTimeZones();
  final now = tz.TZDateTime.now(tz.getLocation('Europe/Warsaw'));
  final sinceMidnight = Duration(
    hours: now.hour,
    minutes: now.minute,
    seconds: now.second,
  );
  final toMidnight = const Duration(days: 1) - sinceMidnight;
  if (sinceMidnight < after) {
    await Future<void>.delayed(after - sinceMidnight);
  } else if (toMidnight < before) {
    await Future<void>.delayed(toMidnight + after);
  }
}

/// Where a request fails: before it reaches the server, or after (the answer is lost).
enum Break { request, answer }

/// Passes requests to the real network, failing the ones [rule] picks like a dropped connection.
///
/// With [killing], a picked request does not fail: it stops there for good, as in an app the OS
/// killed at that moment ([Break.answer] — after the server took it). [killed] completes then.
class FlakyNetwork implements HttpClientAdapter {
  FlakyNetwork(this._inner);

  final HttpClientAdapter _inner;
  Break? Function(RequestOptions request)? rule;
  bool killing = false;
  final List<String> log = [];
  final _killed = Completer<void>();

  /// Completes when a request stopped for a kill.
  Future<void> get killed => _killed.future;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final fault = rule?.call(options);
    log.add('${options.method} ${options.uri.path}');
    if (fault == Break.request) {
      if (killing) return _stop();
      throw _dropped(options);
    }
    final response = await _inner.fetch(options, requestStream, cancelFuture);
    if (fault == Break.answer) {
      await response.stream.drain<void>();
      if (killing) return _stop();
      // The server took it, the answer never came: a receive timeout to the app.
      throw DioException.receiveTimeout(
        requestOptions: options,
        timeout: const Duration(seconds: 30),
      );
    }
    return response;
  }

  /// Never completes: the code after this request never runs, as in a killed process.
  Future<ResponseBody> _stop() {
    if (!_killed.isCompleted) _killed.complete();
    return Completer<ResponseBody>().future;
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

/// The secrets of one phone, in memory: stacks signed in as different users do not share them.
class _MemoryStorage extends FlutterSecureStorage {
  final _values = <String, String>{};

  @override
  Future<String?> read({
    required String key,
    AppleOptions? iOptions,
    AndroidOptions? aOptions,
    LinuxOptions? lOptions,
    WebOptions? webOptions,
    AppleOptions? mOptions,
    WindowsOptions? wOptions,
  }) async => _values[key];

  @override
  Future<void> write({
    required String key,
    required String? value,
    AppleOptions? iOptions,
    AndroidOptions? aOptions,
    LinuxOptions? lOptions,
    WebOptions? webOptions,
    AppleOptions? mOptions,
    WindowsOptions? wOptions,
  }) async {
    if (value == null) {
      _values.remove(key);
    } else {
      _values[key] = value;
    }
  }

  @override
  Future<void> delete({
    required String key,
    AppleOptions? iOptions,
    AndroidOptions? aOptions,
    LinuxOptions? lOptions,
    WebOptions? webOptions,
    AppleOptions? mOptions,
    WindowsOptions? wOptions,
  }) async => _values.remove(key);
}

/// A monotonic clock the test moves; a new one starting near zero is a rebooted phone.
class TestMonotonicClock implements MonotonicClock {
  TestMonotonicClock([this.now = const Duration(minutes: 30)]);

  Duration now;

  @override
  Duration? sinceBoot() => now;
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
    this._key,
    this._secrets,
    this._dios,
  );

  /// A fresh install signed in as [email]: the field worker of the stand by default.
  static Future<Stack> create({
    MonotonicClock? monotonic,
    String email = fieldWorker,
  }) async {
    // A stack keeps its secrets in its own memory storage, so two phones run side by side (task
    // 4.12). The mock keeps any code on the default storage off the app's own Keychain/Keystore
    // entries of app_test.
    FlutterSecureStorage.setMockInitialValues({});
    final dir = Directory.systemTemp.createTempSync('sfa_sync_it');
    final random = Random.secure();
    final key = List.generate(
      32,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
    final stack = await _open(dir, key, monotonic, _MemoryStorage());
    await stack.auth.login(email, password);
    return stack;
  }

  static Future<Stack> _open(
    Directory dir,
    String key,
    MonotonicClock? monotonic,
    _MemoryStorage secrets,
  ) async {
    final db = await AppDatabase.open(File('${dir.path}/sfa.db'), key);
    final store = SecureStore(secrets);
    final authDio = createDio(apiBaseUrl);
    final auth = AuthRepository(
      api: FallbackClient(authDio),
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
    late final Stack stack;
    final sync = SyncService(
      database: db,
      api: apiDio,
      storage: storageDio,
      onError: (error, trace) {
        // A killed app reports nothing: its session is gone.
        if (!stack._killed) fail('sync error: $error\n$trace');
      },
      examplesDirectory: Directory('${dir.path}/examples'),
    );
    stack = Stack._(
      db,
      auth,
      api,
      storage,
      sync,
      VisitStore(db, monotonic: monotonic),
      dir,
      key,
      secrets,
      [authDio, apiDio, storageDio],
    );
    return stack;
  }

  final AppDatabase db;
  final AuthRepository auth;
  final FlakyNetwork api;
  final FlakyNetwork storage;
  final SyncService sync;
  final VisitStore visits;
  final Directory dir;
  final String _key;
  final _MemoryStorage _secrets;
  final List<Dio> _dios;
  bool _killed = false;

  /// The client of the authorised API, over [api] (the messenger's REST, task M.10).
  Dio get apiDio => _dios[1];

  /// Presigned uploads and downloads of the storage.
  Dio get storageDio => _dios[2];

  /// The OS kills the app: whatever runs stops where it is (a request stopped by
  /// [FlakyNetwork.killing] never continues), the database file and the secrets stay. Then the app
  /// starts again over them, signed in as before, the access token gone with the process.
  /// [monotonic] — the clock after the start: a new one for a reboot.
  Future<Stack> restart({MonotonicClock? monotonic}) async {
    _killed = true;
    for (final dio in _dios) {
      dio.close(force: true);
    }
    await sync.dispose();
    await auth.dispose();
    await db.close();
    final next = await _open(dir, _key, monotonic, _secrets);
    expect(await next.auth.restore(), isNotNull);
    return next;
  }

  /// Runs a session that the app is killed in, at the request [rule] of [network] picks, and starts
  /// the app again.
  Future<Stack> killDuringSession(
    FlakyNetwork network,
    Break? Function(RequestOptions request) rule, {
    bool upOnly = false,
  }) async {
    network
      ..killing = true
      ..rule = rule;
    final session = sync.sync(upOnly: upOnly);
    await Future.any([
      network.killed,
      session.then(
        (_) => fail('the session ended without reaching the step to kill at'),
      ),
    ]).timeout(const Duration(seconds: 60));
    return restart();
  }

  Future<String> get userId async => (await db.loadSession())!.$1.id;

  Future<String> get projectId async => (await db.loadSession())!.$2.id;

  /// A photo file of [bytes] bytes, as the camera leaves it.
  File photoFile(String id, {int bytes = 30000}) =>
      File('${dir.path}/$id.jpg')
        ..writeAsBytesSync(List.generate(bytes, (i) => i % 251));

  /// Starts a draft of config version 1 at [outlet] with [template]: slice1_visit at the outlet of
  /// the stand by default.
  Future<String> startVisit({
    DateTime? at,
    String outlet = outletId,
    String template = 'slice1_visit',
  }) async {
    final session = (await db.loadSession())!;
    final visitId = const Uuid().v4();
    await visits.createDraft(
      id: visitId,
      userId: session.$1.id,
      projectId: session.$2.id,
      outletId: outlet,
      configVersion: 1,
      templateKey: template,
      startedAt: at ?? DateTime.now().subtract(const Duration(minutes: 15)),
      start: const GeoPoint(52.23, 21.01, 10),
    );
    return visitId;
  }

  /// Takes a photo for [question] of draft [visitId]; returns its id.
  Future<String> takePhoto(String visitId, String question) async {
    final id = const Uuid().v4();
    await visits.attachPhoto(
      id: id,
      visitId: visitId,
      questionKey: question,
      filePath: photoFile(id).path,
      takenAt: DateTime.now(),
    );
    return id;
  }

  /// A finished, valid visit of config version 1 (slice1_visit) with two photos, started
  /// [startedAgo]; returns the visit and its first photo.
  Future<(String, String)> finishVisit({
    Duration startedAgo = const Duration(minutes: 15),
  }) async {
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
      startedAt: now.subtract(startedAgo),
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
        takenAt: now.subtract(startedAgo ~/ 2),
        source: 'camera',
      );
      await visits.saveAnswer(visitId, question, [id]);
    }
    await visits.saveAnswer(visitId, 'display_ok', true);
    await visits.complete(visitId, finishedAt: now);
    return (visitId, photoId);
  }

  /// «Edit» of finished visit [visitId] the same day: the display check turns to «no», one more
  /// «after» photo; returns the new photo.
  Future<String> correct(String visitId) async {
    await visits.reopen(visitId);
    await visits.saveAnswer(visitId, 'display_ok', false);
    final photo = await takePhoto(visitId, 'shelf_photo_after');
    await visits.complete(visitId, finishedAt: DateTime.now());
    return photo;
  }

  /// A visit with a photo, cancelled with a standard reason of every project (ADR-0040 p. 2).
  Future<String> cancelVisit() async {
    final visitId = await startVisit();
    await takePhoto(visitId, 'shelf_photo_before');
    await visits.cancel(
      visitId,
      reason: 'outlet_closed',
      comment: 'Closed for stocktaking',
      cancelledAt: DateTime.now(),
    );
    return visitId;
  }

  Future<VisitRow> visit(String id) =>
      (db.select(db.visits)..where((v) => v.id.equals(id))).getSingle();

  Future<PhotoRow> photo(String id) =>
      (db.select(db.photos)..where((p) => p.id.equals(id))).getSingle();

  Future<List<PhotoRow>> photosOf(String visitId) =>
      (db.select(db.photos)..where((p) => p.visitId.equals(visitId))).get();

  Future<int> outboxSize() async => (await db.select(db.outbox).get()).length;

  /// Disposes the stack and deletes its files.
  Future<void> dispose() async {
    await sync.dispose();
    for (final dio in _dios) {
      dio.close(force: true);
    }
    await auth.dispose();
    await db.close();
    dir.deleteSync(recursive: true);
  }
}

/// What the server stored, read through the admin API as the project admin of the stand (the API
/// tests check the storage itself; this checks what the phone's sessions left there).
class Server {
  Server._(this._dio);

  static Future<Server> signIn() async {
    final server = Server._(createDio(apiBaseUrl));
    await server._signIn();
    return server;
  }

  final Dio _dio;

  Future<void> _signIn() async {
    final response = await _dio.post<Map<String, dynamic>>(
      '/api/admin/v1/auth/login',
      data: {'email': projectAdmin, 'password': password},
    );
    _dio.options.headers['authorization'] =
        'Bearer ${response.data!['access_token']}';
  }

  /// GET with one new sign-in when the access token expired (15 minutes).
  Future<Response<Map<String, dynamic>>> _get(
    String path, [
    Map<String, dynamic>? query,
  ]) async {
    try {
      return await _dio.get(path, queryParameters: query);
    } on DioException catch (e) {
      if (e.response?.statusCode != 401) rethrow;
      await _signIn();
      return _dio.get(path, queryParameters: query);
    }
  }

  /// Ids of every visit of [userId] in [projectId] the server has.
  Future<Set<String>> visitIds(String projectId, String userId) async {
    final ids = <String>{};
    String? cursor;
    do {
      final page = (await _get('/api/admin/v1/projects/$projectId/visits', {
        'user_id': userId,
        'limit': 200,
        'cursor': ?cursor,
      })).data!;
      for (final v in page['visits'] as List) {
        ids.add((v as Map)['id'] as String);
      }
      cursor = page['next_cursor'] as String?;
    } while (cursor != null);
    return ids;
  }

  /// The card of visit [visitId]: revision, status, answers, photos with their status.
  Future<Map<String, dynamic>> visit(String projectId, String visitId) async =>
      (await _get('/api/admin/v1/projects/$projectId/visits/$visitId')).data!;

  /// Sets a task for [assigneeId] at [outletId] due [dueDate] (admin API, task 4.6); returns its id.
  Future<String> createTask(
    String projectId, {
    required String assigneeId,
    required String outletId,
    required String dueDate,
    required String description,
    bool photoRequired = false,
  }) async {
    final response = await _dio.post<Map<String, dynamic>>(
      '/api/admin/v1/projects/$projectId/tasks',
      data: {
        'items': [
          {'outlet_id': outletId, 'assignee_id': assigneeId},
        ],
        'due_date': dueDate,
        'description': description,
        'photo_required': photoRequired,
      },
    );
    return ((response.data!['tasks'] as List).single as Map)['id'] as String;
  }

  /// Turns the project flag «last price as a hint» on or off (admin API, ADR-0068 p. 4).
  Future<void> setPriceHint(String projectId, bool on) async {
    await _dio.patch<Map<String, dynamic>>(
      '/api/admin/v1/projects/$projectId/settings',
      data: {'price_hint': on},
    );
  }

  /// Turns the messenger of the project on or off (admin API, ADR-0102 p. 9).
  Future<void> setMessenger(String projectId, bool on) async {
    await _dio.patch<Map<String, dynamic>>(
      '/api/admin/v1/projects/$projectId/settings',
      data: {'messenger_enabled': on},
    );
  }

  /// Turns the location log of the project on or off (admin API, ADR-0124 p. 9).
  Future<void> setLocationLog(String projectId, bool on) async {
    await _dio.patch<Map<String, dynamic>>(
      '/api/admin/v1/projects/$projectId/location-settings',
      data: {'enabled': on},
    );
  }

  /// Location points of [userId] on [date] (`YYYY-MM-DD` of the project) as «Day map» reads them
  /// (admin API, ADR-0124 p. 12).
  Future<List<Map<String, dynamic>>> locationPoints(
    String projectId,
    String userId,
    String date,
  ) async {
    final day = (await _get(
      '/api/admin/v1/projects/$projectId/location-points',
      {'user_id': userId, 'date': date},
    )).data!;
    return (day['points'] as List).cast<Map<String, dynamic>>();
  }

  /// The project admin writes [text] in chat [chatId] (admin API, ADR-0102 p. 5), with a card of
  /// [entity] and [files] uploaded through the API first (ADR-0106 p. 3); returns its id.
  Future<String> sendMessage(
    String projectId,
    String chatId,
    String text, {
    Map<String, String>? entity,
    List<({String type, String name, List<int> bytes})> files = const [],
  }) async {
    final ids = <String>[];
    for (final f in files) {
      final id = const Uuid().v4();
      await _dio.put<Map<String, dynamic>>(
        '/api/admin/v1/projects/$projectId/chats/$chatId/attachments/$id',
        data: {
          'content_type': f.type,
          'file_name': f.name,
          'content_base64': base64Encode(f.bytes),
        },
      );
      ids.add(id);
    }
    final id = const Uuid().v4();
    await _dio.put<Map<String, dynamic>>(
      '/api/admin/v1/projects/$projectId/chats/$chatId/messages/$id',
      data: {
        'text': text,
        'entity': ?entity,
        if (ids.isNotEmpty) 'attachment_ids': ids,
      },
    );
    return id;
  }

  /// Messages of chat [chatId] as the server has them, in order (admin API).
  Future<List<Map<String, dynamic>>> messages(
    String projectId,
    String chatId,
  ) async {
    final page = (await _get(
      '/api/admin/v1/projects/$projectId/chats/$chatId/messages',
      {'limit': 200},
    )).data!;
    return [
      for (final m in page['messages'] as List) m as Map<String, dynamic>,
    ];
  }

  /// The project admin read chat [chatId] up to [seq].
  Future<void> readChat(String projectId, String chatId, int seq) async {
    await _dio.post<Map<String, dynamic>>(
      '/api/admin/v1/projects/$projectId/chats/$chatId/read',
      data: {'seq': seq},
    );
  }

  /// Texts of chat [chatId] as the server has them, in order.
  Future<List<String>> messageTexts(String projectId, String chatId) async {
    final page = (await _get(
      '/api/admin/v1/projects/$projectId/chats/$chatId/messages',
      {'limit': 200},
    )).data!;
    return [
      for (final m in page['messages'] as List) (m as Map)['text'] as String,
    ];
  }

  /// The card of task [taskId]: status, the visit that did it.
  Future<Map<String, dynamic>> task(String projectId, String taskId) async =>
      (await _get('/api/admin/v1/projects/$projectId/tasks/$taskId')).data!;

  /// Turns orders of the project on or off with a VAT rate (admin API, ADR-0135).
  Future<void> setOrders(String projectId, bool on) async {
    await _dio.patch<Map<String, dynamic>>(
      '/api/admin/v1/projects/$projectId/order-settings',
      data: {'enabled': on, if (on) 'vat_rate': '23'},
    );
  }

  /// «May create orders» of the field worker [userId] (admin API, ADR-0135).
  Future<void> setCanOrder(String projectId, String userId, bool on) async {
    await _dio.patch<Map<String, dynamic>>(
      '/api/admin/v1/projects/$projectId/users/$userId',
      data: {'can_order': on},
    );
  }

  /// Imports [csv] into the order directory [directory] (admin API, ADR-0130).
  Future<void> importOrderDirectory(
    String projectId,
    String directory,
    String csv,
  ) async {
    final result = await _dio.post<Map<String, dynamic>>(
      '/api/admin/v1/projects/$projectId/order-directories/$directory/import',
      data: {'format': 'csv', 'content_base64': base64Encode(utf8.encode(csv))},
    );
    expect(result.data!['errors'], isEmpty, reason: directory);
  }

  /// Ids of the orders of [userId] the server has (admin API, ADR-0136).
  Future<Set<String>> orderIds(String projectId, String userId) async {
    final page = (await _get('/api/admin/v1/projects/$projectId/orders', {
      'user_id': userId,
      'limit': 200,
    })).data!;
    return {
      for (final o in page['orders'] as List)
        ((o as Map)['id'] as String).toLowerCase(),
    };
  }

  /// The order [orderId] as the admin shows it; null when the server has none.
  Future<Map<String, dynamic>?> order(String projectId, String orderId) async {
    try {
      return (await _get('/api/admin/v1/projects/$projectId/orders/$orderId'))
          .data!;
    } on DioException catch (e) {
      if (e.response?.statusCode == 404) return null;
      rethrow;
    }
  }

  void close() => _dio.close(force: true);
}
