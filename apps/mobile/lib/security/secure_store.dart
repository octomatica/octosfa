import 'dart:math';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:uuid/uuid.dart';

/// Secrets of the app in the OS secure storage: Keychain on iOS, Android Keystore (RFC-1).
///
/// Holds the refresh token, the key of the local database and the installation id sent as
/// `device_id`. The access token is never stored: it lives in memory only.
class SecureStore {
  SecureStore([FlutterSecureStorage? storage])
    : _storage = storage ?? platformStorage;

  /// The storage on a phone.
  static const platformStorage = FlutterSecureStorage(
    // Readable after the first unlock (background sync later), never restored to another device
    // from a backup: the refresh token is bound to this device.
    iOptions: IOSOptions(
      accessibility: KeychainAccessibility.first_unlock_this_device,
    ),
    // A Keystore error is an error, not «no secrets»: by default the plugin would erase every
    // secret, the database key too (ADR-0012 p. 1).
    aOptions: AndroidOptions(resetOnError: false),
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
  Future<String> databaseKey() async =>
      await readDatabaseKey() ?? await createDatabaseKey();

  /// The stored database key, or null if there is none. Throws [KeyStoreException] if the storage
  /// cannot be read: that is not «no key» (ADR-0012 p. 1).
  Future<String?> readDatabaseKey() =>
      _guard(() => _storage.read(key: _databaseKey));

  /// Puts back the key of an existing database, as the server returned it (ADR-0042 p. 8).
  Future<void> writeDatabaseKey(String key) =>
      _guard(() => _storage.write(key: _databaseKey, value: key));

  /// Creates and stores a new database key. Only for a database file that does not exist yet.
  Future<String> createDatabaseKey() => _guard(() async {
    final random = Random.secure();
    final key = List.generate(
      32,
      (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
    ).join();
    await _storage.write(key: _databaseKey, value: key);
    return key;
  });

  /// Random id of this installation, not a hardware id. Android drops it with the app; on iOS the
  /// Keychain keeps it (and the refresh token) across a reinstall.
  Future<String> installationId() =>
      _readOrCreate(_installationId, () => const Uuid().v4());

  /// Forgets the refresh token and the database key: used when the local database can no longer
  /// be opened with its key. The installation id stays.
  Future<void> deleteSessionSecrets() => _guard(() async {
    for (final key in [_refreshToken, _databaseKey]) {
      await _storage.delete(key: key);
    }
  });

  /// Test hook of the staging build (ADR-0042 p. 9): forgets everything a failed Android Keystore
  /// or an iPhone restored from a backup loses — the database key, the refresh token and the
  /// installation id. The database file and its id stay.
  Future<void> forgetAllForTest() => _guard(() async {
    for (final key in [_refreshToken, _databaseKey, _installationId]) {
      await _storage.delete(key: key);
    }
  });

  static Future<T> _guard<T>(Future<T> Function() action) async {
    try {
      return await action();
    } on PlatformException catch (e) {
      throw KeyStoreException(e.code);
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

/// The OS secure storage failed (e.g. an Android Keystore error). Nothing is deleted: the app asks
/// to try again (ADR-0012 p. 1).
class KeyStoreException implements Exception {
  const KeyStoreException(this.code);

  /// Platform error code; the message may carry key material, so it is not kept.
  final String code;

  @override
  String toString() => 'KeyStoreException: $code';
}
