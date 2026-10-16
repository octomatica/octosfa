import 'dart:io';

import 'package:dio/dio.dart';
import 'package:path_provider/path_provider.dart';

import '../api/generated/export.dart';
import '../api/http.dart';
import '../auth/auth_interceptor.dart';
import '../auth/auth_repository.dart';
import '../config/app_config.dart';
import '../data/db/database.dart';
import '../device/device_registration.dart';
import '../security/secure_store.dart';

/// Everything the app runs on, created once at start.
class AppDependencies {
  AppDependencies._(this.database, this.auth, this.api, this._dios);

  /// Opens the encrypted database and wires the API clients for [config].
  ///
  /// Parameters other than [config] replace platform parts in tests.
  static Future<AppDependencies> create(
    AppConfig config, {
    SecureStore? store,
    Directory? dataDirectory,
    DeviceRegistrationSource? device,
  }) async {
    final secrets = store ?? SecureStore();
    final directory = dataDirectory ?? await getApplicationSupportDirectory();
    final database = await openDatabase(
      File('${directory.path}/sfa.db'),
      secrets,
    );

    // Sign-in and refresh: without the auth interceptor.
    final authDio = createDio(config.apiBaseUrl);
    final auth = AuthRepository(
      api: FallbackClient(authDio),
      store: secrets,
      database: database,
      device: device ?? PlatformDeviceRegistration(secrets),
    );
    // Authorised endpoints (sync from slice 1): access token, refresh on 401.
    final apiDio = createDio(config.apiBaseUrl);
    apiDio.interceptors.add(AuthInterceptor(auth, apiDio));
    return AppDependencies._(database, auth, MobileApi(apiDio), [
      authDio,
      apiDio,
    ]);
  }

  final AppDatabase database;
  final AuthRepository auth;

  /// Client of the authorised mobile API.
  final MobileApi api;

  final List<Dio> _dios;

  Future<void> dispose() async {
    for (final dio in _dios) {
      dio.close(force: true);
    }
    await auth.dispose();
    await database.close();
  }
}

/// Opens the local database with its key from the secure storage.
///
/// If the database cannot be read with the stored key (the key was lost, e.g. the OS storage was
/// reset), the file is deleted together with the session secrets and a new database is created:
/// the user signs in again. In slice 0 the database holds only the user and the project, which the
/// next sign-in restores. Only a wrong key leads here (SQLITE_NOTADB), not other SQLite errors.
/// TODO(slice 1): revisit before the outbox lives here. Note that flutter_secure_storage on Android
/// erases all secrets on a Keystore decryption error (`resetOnError`, on by default), which also
/// ends here.
Future<AppDatabase> openDatabase(File file, SecureStore store) async {
  try {
    return await AppDatabase.open(file, await store.databaseKey());
  } on DatabaseKeyException {
    for (final suffix in ['', '-wal', '-shm', '-journal']) {
      final f = File('${file.path}$suffix');
      if (f.existsSync()) f.deleteSync();
    }
    await store.deleteSessionSecrets();
    return AppDatabase.open(file, await store.databaseKey());
  }
}
