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
import '../data/field_data.dart';
import '../data/visits.dart';
import '../location/geolocation.dart';
import '../photos/camera.dart';
import '../sync/sync_service.dart';
import 'field_work.dart';

/// Everything the app runs on, created once at start.
class AppDependencies {
  AppDependencies._(
    this.database,
    this.auth,
    this.api,
    this.sync,
    this.work,
    this._dios,
  );

  /// Opens the encrypted database and wires the API clients for [config].
  ///
  /// Throws [KeyStoreException] if the secure storage cannot be read: nothing is deleted, the app
  /// offers to retry. [onDatabaseReset] reports a database deleted for a lost key; [onSyncError]
  /// reports unexpected errors of the sync and the field screens. Other parameters replace
  /// platform parts in tests.
  static Future<AppDependencies> create(
    AppConfig config, {
    SecureStore? store,
    Directory? dataDirectory,
    DeviceRegistrationSource? device,
    void Function(String reason)? onDatabaseReset,
    void Function(Object error, StackTrace stack)? onSyncError,
    LocationPlatform? location,
    CameraSource? camera,
  }) async {
    final secrets = store ?? SecureStore();
    final directory = dataDirectory ?? await getApplicationSupportDirectory();
    final database = await openDatabase(
      File('${directory.path}/sfa.db'),
      secrets,
      onReset: onDatabaseReset,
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
    // Presigned uploads to the photo storage: absolute URLs, no auth header, no JSON default.
    final storageDio = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 10),
        sendTimeout: const Duration(seconds: 60),
        receiveTimeout: const Duration(seconds: 30),
      ),
    );
    final sync = SyncService(
      database: database,
      api: apiDio,
      storage: storageDio,
      onError: onSyncError,
    );
    final work = FieldWork(
      data: FieldData(database),
      visits: VisitStore(database),
      location: Geolocation(location ?? const GeolocatorPlatformLocation()),
      camera: camera ?? const PluginCameraSource(),
      photosDirectory: Directory('${directory.path}/photos'),
      onError: onSyncError,
    );
    return AppDependencies._(database, auth, MobileApi(apiDio), sync, work, [
      authDio,
      apiDio,
      storageDio,
    ]);
  }

  final AppDatabase database;
  final AuthRepository auth;

  /// Client of the authorised mobile API.
  final MobileApi api;

  final SyncService sync;

  /// What the field screens work with.
  final FieldWork work;

  final List<Dio> _dios;

  Future<void> dispose() async {
    await sync.dispose();
    for (final dio in _dios) {
      dio.close(force: true);
    }
    await auth.dispose();
    await database.close();
  }
}

/// Opens the local database with its key from the secure storage (ADR-0012, ADR-0021 p. 11).
///
/// - The storage cannot be read: [KeyStoreException], nothing is touched; the app offers to retry.
/// - No database file: a new key and a new database.
/// - The file exists but its key is missing or does not open it (SQLITE_NOTADB): until the server
///   keeps a copy of the key (slice 3) the database cannot be recovered. It is deleted together
///   with the session secrets, [onReset] reports why, and the user signs in again.
/// - Other SQLite errors (full disk, I/O) are rethrown and delete nothing.
Future<AppDatabase> openDatabase(
  File file,
  SecureStore store, {
  void Function(String reason)? onReset,
}) async {
  final key = await store.readDatabaseKey();
  if (key == null) {
    if (file.existsSync()) await _reset(file, store, 'key_missing', onReset);
    return AppDatabase.open(file, await store.createDatabaseKey());
  }
  try {
    return await AppDatabase.open(file, key);
  } on DatabaseKeyException {
    await _reset(file, store, 'key_mismatch', onReset);
    return AppDatabase.open(file, await store.createDatabaseKey());
  }
}

Future<void> _reset(
  File file,
  SecureStore store,
  String reason,
  void Function(String reason)? onReset,
) async {
  await store.deleteSessionSecrets();
  for (final suffix in ['', '-wal', '-shm', '-journal']) {
    final f = File('${file.path}$suffix');
    if (f.existsSync()) f.deleteSync();
  }
  onReset?.call(reason);
}
