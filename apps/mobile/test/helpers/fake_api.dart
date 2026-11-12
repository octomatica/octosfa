import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:sfa/api/generated/export.dart';
import 'package:sfa/api/http.dart';
import 'package:sfa/auth/auth_interceptor.dart';
import 'package:sfa/auth/auth_repository.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/device/device_registration.dart';
import 'package:sfa/security/secure_store.dart';
import 'package:sfa/sync/process_ports.dart';

/// A reply of [FakeApi]: status and JSON body, or a network failure.
class FakeReply {
  const FakeReply(this.status, [this.body = const {}, this.headers = const {}]);

  const FakeReply.offline() : status = 0, body = const {}, headers = const {};

  /// The request reached the server, the answer did not come back (a receive timeout).
  const FakeReply.lost() : status = -1, body = const {}, headers = const {};

  final int status;
  final Map<String, Object?> body;
  final Map<String, String> headers;

  bool get isOffline => status == 0;

  bool get isLost => status == -1;
}

typedef FakeHandler = FutureOr<FakeReply> Function(
  RequestOptions request,
  Map<String, Object?> body,
);

/// HTTP adapter answering by path, recording requests. No real network.
class FakeApi implements HttpClientAdapter {
  final Map<String, FakeHandler> routes = {};
  final List<RequestOptions> requests = [];
  final List<Map<String, Object?>> bodies = [];

  int count(String path) => requests.where((r) => r.path == path).length;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    final raw = requestStream == null
        ? ''
        : utf8.decode(await requestStream.expand((chunk) => chunk).toList());
    final body = raw.isEmpty
        ? <String, Object?>{}
        : jsonDecode(raw) as Map<String, Object?>;
    bodies.add(body);
    final handler = routes[options.path];
    if (handler == null) {
      return _json(404, {'message': 'no route ${options.path}'});
    }
    final reply = await handler(options, body);
    if (reply.isOffline) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'offline',
        error: const SocketException('offline'),
      );
    }
    if (reply.isLost) {
      throw DioException.receiveTimeout(
        requestOptions: options,
        timeout: const Duration(seconds: 30),
      );
    }
    return _json(reply.status, reply.body, reply.headers);
  }

  ResponseBody _json(
    int status,
    Map<String, Object?> body, [
    Map<String, String> headers = const {},
  ]) => ResponseBody.fromString(
    // 204 has no body, as from the API.
    status == 204 ? '' : jsonEncode(body),
    status,
    headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
      for (final h in headers.entries) h.key: [h.value],
    },
  );

  @override
  void close({bool force = false}) {}
}

const loginPath = '/api/mobile/v1/auth/login';

/// `PUT` and `GET` of the database key copy (ADR-0042).
String dbKeyPath(String dbId) => '/api/mobile/v1/db-keys/$dbId';
const refreshPath = '/api/mobile/v1/auth/refresh';
const logoutPath = '/api/mobile/v1/auth/logout';

const userId = '11111111-1111-4111-8111-111111111111';
const projectId = '22222222-2222-4222-8222-222222222222';

Map<String, Object?> loginBody({
  String access = 'access-1',
  String refresh = 'refresh-1',
}) => {
  'access_token': access,
  'access_expires_in': 900,
  'refresh_token': refresh,
  'refresh_expires_in': 2592000,
  'user': {'id': userId, 'name': 'Field Worker', 'email': 'field@example.test'},
  'project': {'id': projectId, 'name': 'Demo Merch'},
};

Map<String, Object?> tokensBody(String access, String refresh) => {
  'access_token': access,
  'access_expires_in': 900,
  'refresh_token': refresh,
  'refresh_expires_in': 2592000,
};

Map<String, Object?> error(int status, String message) => {
  'statusCode': status,
  'error': 'Error',
  'message': message,
};

class FakeDevice implements DeviceRegistrationSource {
  @override
  Future<DeviceRegistrationInput> read() async => deviceRegistration(
    deviceId: 'install-1',
    model: 'Test Phone',
    osVersion: 'Android 14 (SDK 34)',
    appVersion: '1.0.0+1',
  );
}

/// A settable clock.
class TestClock {
  DateTime now = DateTime.utc(2026, 10, 16, 9);

  DateTime call() => now;
}

/// The app's auth stack over [FakeApi]: real repository, encrypted database, secure store (with the
/// plugin's in-memory mock).
class AuthHarness {
  AuthHarness._(
    this.api,
    this.store,
    this.database,
    this.auth,
    this.apiDio,
    this.clock,
  );

  static Future<AuthHarness> create({
    required Directory directory,
    FakeApi? api,
    Map<String, String> secrets = const {},
    bool resetSecrets = true,
    SessionLock? lock,
    Directory? photosDirectory,
  }) async {
    if (resetSecrets) {
      FlutterSecureStorage.setMockInitialValues(Map.of(secrets));
    }
    final fake = api ?? FakeApi();
    final store = SecureStore(const FlutterSecureStorage());
    final database = await AppDatabase.open(
      File('${directory.path}/sfa.db'),
      await store.databaseKey(),
    );
    final clock = TestClock();
    final authDio = createDio('http://api.test')..httpClientAdapter = fake;
    final auth = AuthRepository(
      api: FallbackClient(authDio),
      store: store,
      database: database,
      device: FakeDevice(),
      lock: lock,
      photosDirectory: photosDirectory,
      clock: clock.call,
    );
    final apiDio = createDio('http://api.test')..httpClientAdapter = fake;
    apiDio.interceptors.add(AuthInterceptor(auth, apiDio));
    return AuthHarness._(fake, store, database, auth, apiDio, clock);
  }

  final FakeApi api;
  final SecureStore store;
  final AppDatabase database;
  final AuthRepository auth;

  /// A client of authorised endpoints, with the auth interceptor.
  final Dio apiDio;
  final TestClock clock;

  Future<void> dispose() async {
    await auth.dispose();
    await database.close();
  }
}
