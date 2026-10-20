import 'dart:async';

import 'package:dio/dio.dart';

import '../api/generated/export.dart';
import '../data/db/database.dart';
import '../device/device_registration.dart';
import '../security/secure_store.dart';
import '../sync/process_ports.dart';
import 'auth_errors.dart';
import 'session.dart';

/// Sign-in and tokens of the mobile app (RFC-1 «Аутентификация и безопасность офлайн», ADR-0002).
///
/// - The refresh token lives only in [SecureStore]; the access token only in memory.
/// - The user and project from the sign-in response are kept in the local database, so the app
///   opens without network and with an expired access token.
/// - One refresh at a time: the API rotates refresh tokens and treats a reused one as stolen, so two
///   parallel refreshes with the same token would end the session. With a [SessionLock], also one
///   at a time in the process: the app and a background task (ADR-0022 p. 3).
class AuthRepository {
  AuthRepository({
    required this._api,
    required this._store,
    required AppDatabase database,
    required this._device,
    this._lock,
    this._onSignedIn,
    DateTime Function()? clock,
  }) : _db = database,
       _clock = clock ?? DateTime.now;

  /// The access token is renewed this long before the API would reject it.
  static const expirySkew = Duration(seconds: 30);

  final FallbackClient _api;
  final SecureStore _store;
  final AppDatabase _db;
  final DeviceRegistrationSource _device;
  final SessionLock? _lock;

  /// After every sign-in: the copy of the database key is sent again (ADR-0042 p. 7).
  final void Function()? _onSignedIn;
  final DateTime Function() _clock;

  final _expired = StreamController<void>.broadcast();
  String? _accessToken;
  DateTime? _accessValidUntil;
  Future<String>? _refreshing;

  /// Fires when the refresh token is rejected and the user has to sign in again.
  Stream<void> get sessionExpired => _expired.stream;

  /// The access token in memory if it is still valid.
  String? get currentAccessToken {
    final until = _accessValidUntil;
    if (_accessToken == null || until == null || !_clock().isBefore(until)) {
      return null;
    }
    return _accessToken;
  }

  /// The session stored on the device, if the user signed in and was not signed out. Works offline.
  Future<Session?> restore() async {
    if (await _store.readRefreshToken() == null) return null;
    final stored = await _db.loadSession();
    if (stored == null) return null;
    return Session(user: stored.$1, project: stored.$2);
  }

  /// Signs in with email and password and registers this device. Throws [LoginException].
  Future<Session> login(String email, String password) async {
    final MobileLoginResponse response;
    try {
      response = await _api.postApiMobileV1AuthLogin(
        body: MobileLoginRequestInput(
          email: email.trim(),
          password: password,
          device: await _device.read(),
        ),
      );
    } on DioException catch (e) {
      throw LoginException(loginFailureOf(e));
    }
    await _store.writeRefreshToken(response.refreshToken);
    _keepAccess(response.accessToken, response.accessExpiresIn);
    final session = Session(
      user: UserRow(
        id: response.user.id,
        name: response.user.name,
        email: response.user.email,
      ),
      project: ProjectRow(id: response.project.id, name: response.project.name),
    );
    await _db.saveSession(session.user, session.project);
    _onSignedIn?.call();
    return session;
  }

  /// A valid access token: the one in memory or a refreshed one.
  ///
  /// Throws [SessionExpiredException] if the refresh token is rejected, [DioException] on network
  /// and server errors (the session stays: offline is normal).
  Future<String> accessToken() async =>
      currentAccessToken ??
      await _locked(() async => currentAccessToken ?? await _shared());

  /// Exchanges the refresh token for a new pair. Concurrent callers share one request.
  Future<String> refresh() => _locked(_shared);

  Future<String> _locked(Future<String> Function() body) =>
      _lock?.run(body) ?? body();

  Future<String> _shared() =>
      _refreshing ??= _refresh().whenComplete(() => _refreshing = null);

  Future<String> _refresh() async {
    final token = await _store.readRefreshToken();
    if (token == null) {
      await _endSession();
      throw const SessionExpiredException();
    }
    final MobileTokens tokens;
    try {
      tokens = await _api.postApiMobileV1AuthRefresh(
        body: MobileRefreshRequestInput(refreshToken: token),
      );
    } on DioException catch (e) {
      if (e.response?.statusCode == 401) {
        await _endSession();
        throw const SessionExpiredException();
      }
      rethrow;
    }
    await _store.writeRefreshToken(tokens.refreshToken);
    _keepAccess(tokens.accessToken, tokens.accessExpiresIn);
    return tokens.accessToken;
  }

  void _keepAccess(String token, int expiresInSeconds) {
    _accessToken = token;
    _accessValidUntil = _clock().add(
      Duration(seconds: expiresInSeconds) - expirySkew,
    );
  }

  /// Forgets the tokens. The local data stays (RFC-1: a failed refresh keeps the outbox).
  Future<void> _endSession() async {
    _accessToken = null;
    _accessValidUntil = null;
    await _store.deleteRefreshToken();
    _expired.add(null);
  }

  Future<void> dispose() => _expired.close();
}
