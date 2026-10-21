import 'dart:io';

import 'package:dio/dio.dart';

import '../api/generated/export.dart';
import '../auth/auth_errors.dart';
import '../auth/session.dart';
import '../data/db/database.dart';
import '../data/db/database_id.dart';
import '../data/db/open_database.dart';
import '../device/device_registration.dart';
import 'secure_store.dart';

/// Brings back the key of a database the phone can no longer open (ADR-0012 p. 2, ADR-0042 p. 8):
/// the user signs in, the app asks the server for the copy of the key by the database id.
///
/// - The copy opens the database: the key goes back to the secure storage, the database stays.
/// - No copy (404 `db_key_not_found`) or it does not open the database: the database is deleted
///   ([resetDatabase], reported as `key_not_recovered` / `key_copy_mismatch`), a clean one created.
/// - Another user of the database has a live copy (409 `other_user`): [LoginException]
///   `otherUserData`, nothing deleted, the user is not signed in.
/// - Either way the user is signed in: the refresh token is stored, the user and project are saved
///   in the database, and the app opens it again.
/// - Sign-in refused, no network, another answer of the server (a 404 without the code too: a
///   missing route must not delete data): [LoginException], nothing deleted.
class KeyRecovery {
  KeyRecovery({
    required this._http,
    required this._store,
    required this._device,
    required File database,
    required this._dbId,
    this._onReset,
  }) : _file = database;

  final Dio _http;
  final SecureStore _store;
  final DeviceRegistrationSource _device;
  final File _file;
  final String _dbId;
  final void Function(String reason)? _onReset;

  static final _hexKey = RegExp(r'^[0-9a-f]{64}$');

  Future<Session> signIn(String email, String password) async {
    final MobileLoginResponse response;
    try {
      response = await FallbackClient(_http).postApiMobileV1AuthLogin(
        body: MobileLoginRequestInput(
          email: email.trim(),
          password: password,
          device: await _device.read(),
        ),
      );
    } on DioException catch (e) {
      throw LoginException(loginFailureOf(e));
    }
    final key = await _fetchKey(response.accessToken);
    final database = key == null
        ? await _fresh('key_not_recovered')
        : await _restore(key);
    final session = Session(
      user: UserRow(
        id: response.user.id,
        name: response.user.name,
        email: response.user.email,
      ),
      project: ProjectRow(id: response.project.id, name: response.project.name),
    );
    try {
      await _store.writeRefreshToken(response.refreshToken);
      await database.saveSession(session.user, session.project);
    } finally {
      await database.close();
    }
    return session;
  }

  /// The key from the server; null — there is none to give (404 `db_key_not_found`).
  Future<String?> _fetchKey(String accessToken) async {
    // A client of its own for one request with the fresh access token; the adapter is shared, so it
    // is not closed.
    final authorised = Dio(
      _http.options.copyWith(
        headers: {
          ..._http.options.headers,
          'Authorization': 'Bearer $accessToken',
        },
      ),
    )..httpClientAdapter = _http.httpClientAdapter;
    try {
      return (await FallbackClient(authorised)
              .getApiMobileV1DbKeysDbId(dbId: _dbId))
          .key;
    } on DioException catch (e) {
      if (isNetworkError(e)) throw const LoginException(LoginFailure.offline);
      final status = e.response?.statusCode;
      final code = status == 404 || status == 409
          ? _refusal(e.response?.data)
          : null;
      if (status == 404 && code == DbKeyRefusedCode.dbKeyNotFound) return null;
      if (status == 409 && code == DbKeyRefusedCode.otherUser) {
        throw const LoginException(LoginFailure.otherUserData);
      }
      throw const LoginException(LoginFailure.unexpected);
    }
  }

  static DbKeyRefusedCode? _refusal(Object? body) {
    if (body is! Map<String, Object?>) return null;
    try {
      return DbKeyRefused.fromJson(body).code;
    } on Object {
      return null;
    }
  }

  Future<AppDatabase> _restore(String key) async {
    if (!_hexKey.hasMatch(key)) return _fresh('key_copy_mismatch');
    await _store.writeDatabaseKey(key);
    try {
      return await AppDatabase.open(_file, key);
    } on DatabaseKeyException {
      return _fresh('key_copy_mismatch');
    }
  }

  Future<AppDatabase> _fresh(String reason) async {
    await resetDatabase(_file, _store, reason, _onReset);
    DatabaseId(_file).create();
    return AppDatabase.open(_file, await _store.createDatabaseKey());
  }
}
