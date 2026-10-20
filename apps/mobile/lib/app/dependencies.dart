import 'dart:io';

import 'package:dio/dio.dart';
import 'package:path_provider/path_provider.dart';

import '../api/generated/export.dart';
import '../api/http.dart';
import '../background/background_tasks.dart';
import '../auth/auth_interceptor.dart';
import '../auth/auth_repository.dart';
import '../config/app_config.dart';
import '../data/db/database.dart';
import '../device/device_registration.dart';
import '../security/secure_store.dart';
import '../data/field_data.dart';
import '../data/visits.dart';
import '../location/geolocation.dart';
import '../features/visit/visit_context.dart' show loadTimeZones;
import '../photos/camera.dart';
import '../photos/gallery.dart';
import '../sync/app_version.dart';
import '../sync/process_ports.dart';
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
    this.background,
  );

  /// Opens the encrypted database and wires the API clients for [config].
  ///
  /// Throws [KeyStoreException] if the secure storage cannot be read: nothing is deleted, the app
  /// offers to retry. [onDatabaseReset] reports a database deleted for a lost key; [onSyncError]
  /// reports unexpected errors of the sync and the field screens. [lock] makes sync sessions and
  /// refreshes wait for a background task's and [background] schedules the upload task
  /// (ADR-0022). [appVersion] goes with every request and is compared with the minimum version
  /// (ADR-0044); null — not told, never «update the app». Other parameters replace platform parts
  /// in tests.
  static Future<AppDependencies> create(
    AppConfig config, {
    SecureStore? store,
    Directory? dataDirectory,
    DeviceRegistrationSource? device,
    void Function(String reason)? onDatabaseReset,
    void Function(Object error, StackTrace stack)? onSyncError,
    LocationPlatform? location,
    CameraSource? camera,
    GallerySource? gallery,
    SessionLock? lock,
    BackgroundTasks? background,
    String? appVersion,
  }) async {
    loadTimeZones();
    final secrets = store ?? SecureStore();
    final directory = dataDirectory ?? await getApplicationSupportDirectory();
    final database = await openDatabase(
      File('${directory.path}/sfa.db'),
      secrets,
      onReset: onDatabaseReset,
    );
    final core = _Core(
      config,
      database,
      secrets,
      device: device,
      onSyncError: onSyncError,
      lock: lock,
      appVersion: appVersion,
    );
    final work = FieldWork(
      data: FieldData(database, appVersion: appVersion),
      visits: VisitStore(database),
      location: Geolocation(location ?? const GeolocatorPlatformLocation()),
      camera: camera ?? const PluginCameraSource(),
      gallery: gallery ?? const PluginGallerySource(),
      photosDirectory: Directory('${directory.path}/photos'),
      onError: onSyncError,
    );
    return AppDependencies._(
      database,
      core.auth,
      MobileApi(core.apiDio),
      core.sync,
      work,
      core.dios,
      background,
    );
  }

  final AppDatabase database;
  final AuthRepository auth;

  /// Client of the authorised mobile API.
  final MobileApi api;

  final SyncService sync;

  /// What the field screens work with.
  final FieldWork work;

  /// Background tasks of the OS (ADR-0022); null in tests without them.
  final BackgroundTasks? background;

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

/// What the app and a background task share: the API clients, sign-in and refresh, the sync.
class _Core {
  _Core(
    AppConfig config,
    AppDatabase database,
    SecureStore secrets, {
    DeviceRegistrationSource? device,
    void Function(Object error, StackTrace stack)? onSyncError,
    SessionLock? lock,
    HttpClientAdapter? http,
    HttpClientAdapter? storageHttp,
    String? appVersion,
  }) {
    // The app version in every request, the minimum version of every response (ADR-0044).
    final version = appVersion == null
        ? null
        : AppVersionInterceptor.storing(
            appVersion,
            database,
            onStoreError: onSyncError,
          );
    // Sign-in and refresh: without the auth interceptor.
    final authDio = createDio(config.apiBaseUrl);
    if (http != null) authDio.httpClientAdapter = http;
    if (version != null) authDio.interceptors.add(version);
    auth = AuthRepository(
      api: FallbackClient(authDio),
      store: secrets,
      database: database,
      device: device ?? PlatformDeviceRegistration(secrets),
      lock: lock,
    );
    // Authorised endpoints (sync from slice 1): access token, refresh on 401.
    apiDio = createDio(config.apiBaseUrl);
    if (http != null) apiDio.httpClientAdapter = http;
    if (version != null) apiDio.interceptors.add(version);
    apiDio.interceptors.add(AuthInterceptor(auth, apiDio));
    // Presigned uploads to the photo storage: absolute URLs, no auth header, no JSON default.
    final storageDio = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 10),
        sendTimeout: const Duration(seconds: 60),
        receiveTimeout: const Duration(seconds: 30),
      ),
    );
    if (storageHttp != null) storageDio.httpClientAdapter = storageHttp;
    sync = SyncService(
      database: database,
      api: apiDio,
      storage: storageDio,
      onError: onSyncError,
      lock: lock,
      appVersion: appVersion,
    );
    dios = [authDio, apiDio, storageDio];
  }

  late final AuthRepository auth;
  late final Dio apiDio;
  late final SyncService sync;
  late final List<Dio> dios;
}

/// What a background task of the OS sends the outbox with (ADR-0022): the database, sign-in and
/// the sync, no screens.
class BackgroundDependencies {
  BackgroundDependencies._(this.database, this.store, this._core);

  /// Opens the existing database for a background task, or null when there is nothing a task may
  /// do: no database, or its key is missing or wrong (ADR-0022 p. 4: only the app, when opened,
  /// handles that; [onSkipped] reports each case). Never deletes nor creates a database or a key.
  /// Throws [KeyStoreException] if the secure storage cannot be read. [appVersion] as in
  /// [AppDependencies.create]. [http] and [storageHttp] replace the network in tests.
  static Future<BackgroundDependencies?> open(
    AppConfig config, {
    SecureStore? store,
    Directory? dataDirectory,
    DeviceRegistrationSource? device,
    void Function(String reason)? onSkipped,
    void Function(Object error, StackTrace stack)? onSyncError,
    SessionLock? lock,
    HttpClientAdapter? http,
    HttpClientAdapter? storageHttp,
    String? appVersion,
  }) async {
    final secrets = store ?? SecureStore();
    final directory = dataDirectory ?? await getApplicationSupportDirectory();
    final file = File('${directory.path}/sfa.db');
    if (!file.existsSync()) {
      // The task is scheduled only with something in the outbox: a database gone since is news.
      onSkipped?.call('database_missing');
      return null;
    }
    final key = await secrets.readDatabaseKey();
    if (key == null) {
      onSkipped?.call('key_missing');
      return null;
    }
    final AppDatabase database;
    try {
      database = await AppDatabase.open(file, key);
    } on DatabaseKeyException {
      onSkipped?.call('key_mismatch');
      return null;
    }
    return BackgroundDependencies._(
      database,
      secrets,
      _Core(
        config,
        database,
        secrets,
        device: device,
        onSyncError: onSyncError,
        lock: lock,
        http: http,
        storageHttp: storageHttp,
        appVersion: appVersion,
      ),
    );
  }

  final AppDatabase database;
  final SecureStore store;
  final _Core _core;

  SyncService get sync => _core.sync;

  Future<void> dispose() async {
    await _core.sync.dispose();
    for (final dio in _core.dios) {
      dio.close(force: true);
    }
    await _core.auth.dispose();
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
