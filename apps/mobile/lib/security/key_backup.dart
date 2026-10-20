import 'package:dio/dio.dart';

import '../api/generated/export.dart';
import '../auth/auth_errors.dart';
import 'secure_store.dart';

/// Sends the copy of the database key to the server (ADR-0042 p. 7): in the first full sync session
/// after the app starts and after every sign-in, until the server confirms it. Never throws: a
/// failure only means the next session tries again.
class KeyBackup {
  KeyBackup({
    required this.dbId,
    required this._store,
    required Dio api,
    this._onError,
  }) : _client = FallbackClient(api);

  /// Open id of the local database.
  final String dbId;
  final SecureStore _store;
  final FallbackClient _client;
  final void Function(Object error, StackTrace stack)? _onError;

  bool _saved = false;

  /// A new sign-in: the copy is sent again (the server binds it to the new session's device).
  void signedIn() => _saved = false;

  Future<void> ensure() async {
    if (_saved) return;
    try {
      final key = await _store.readDatabaseKey();
      if (key == null) return;
      await _client.putApiMobileV1DbKeysDbId(
        dbId: dbId,
        body: DbKeyInput(key: key),
      );
      _saved = true;
    } on DioException catch (e, stack) {
      // Offline, signed out, outbox-only token, the server keeps no copies: the next session.
      final expected =
          isNetworkError(e) ||
          e.error is SessionExpiredException ||
          const {401, 403, 503}.contains(e.response?.statusCode);
      if (!expected) _onError?.call(e, stack);
    } on KeyStoreException {
      // The storage is failing right now; the next session tries again.
    }
  }
}
