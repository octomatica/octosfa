import 'dart:math';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:uuid/uuid.dart';

/// Secrets of the app in the OS secure storage: Keychain on iOS, Android Keystore (RFC-1).
///
/// Holds the refresh token, the key of the local database and the installation id sent as
/// `device_id`. The access token is never stored: it lives in memory only.
class SecureStore {
  SecureStore([FlutterSecureStorage? storage])
    : _storage =
          storage ??
          const FlutterSecureStorage(
            // Readable after the first unlock (background sync later), never restored to another
            // device from a backup: the refresh token is bound to this device.
            iOptions: IOSOptions(
              accessibility: KeychainAccessibility.first_unlock_this_device,
            ),
          );

  final FlutterSecureStorage _storage;

  static const _refreshToken = 'auth.refresh_token';
  static const _databaseKey = 'db.key';
  static const _installationId = 'device.installation_id';

  Future<String?> readRefreshToken() => _storage.read(key: _refreshToken);

  Future<void> writeRefreshToken(String token) =>
      _storage.write(key: _refreshToken, value: token);

  Future<void> deleteRefreshToken() => _storage.delete(key: _refreshToken);

  /// 256-bit key of the local database (hex), created on first use.
  Future<String> databaseKey() => _readOrCreate(_databaseKey, () {
    final random = Random.secure();
    return List.generate(
      32,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
  });

  /// Random id of this installation, not a hardware id. Android drops it with the app; on iOS the
  /// Keychain keeps it (and the refresh token) across a reinstall.
  Future<String> installationId() =>
      _readOrCreate(_installationId, () => const Uuid().v4());

  /// Forgets the refresh token and the database key: used when the local database can no longer
  /// be opened with its key. The installation id stays.
  Future<void> deleteSessionSecrets() async {
    for (final key in [_refreshToken, _databaseKey]) {
      await _storage.delete(key: key);
    }
  }

  Future<String> _readOrCreate(String key, String Function() create) async {
    final existing = await _storage.read(key: key);
    if (existing != null) return existing;
    final value = create();
    await _storage.write(key: key, value: value);
    return value;
  }
}
