import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart' show Locale;
import 'package:path_provider/path_provider.dart';

import '../api/generated/export.dart';
import '../api/http.dart';
import '../background/background_tasks.dart';
import '../chat/chat_realtime.dart';
import '../chat/messenger.dart';
import '../auth/auth_interceptor.dart';
import '../auth/auth_repository.dart';
import '../config/app_config.dart';
import '../data/db/database.dart';
import '../data/db/database_id.dart';
import '../data/db/open_database.dart';
import '../device/about_app.dart';
import '../device/device_registration.dart';
import '../l10n/language.dart';
import '../security/key_backup.dart';
import '../security/key_recovery.dart';
import '../security/secure_store.dart';
import '../data/field_data.dart';
import '../data/orders.dart';
import '../data/team.dart';
import '../data/visits.dart';
import '../location/geolocation.dart';
import '../location/location_log.dart';
import '../map/map_tiles.dart';
import '../features/visit/visit_context.dart' show loadTimeZones;
import '../photos/app_photos.dart';
import '../photos/camera.dart';
import '../photos/capture_journal.dart';
import '../photos/gallery.dart';
import '../push/push_messaging.dart';
import '../push/push_service.dart';
import '../push/push_settings.dart';
import '../reminders/end_of_day_reminder.dart';
import '../sync/app_version.dart';
import '../sync/process_ports.dart';
import '../sync/sync_service.dart';
import 'field_work.dart';

export '../data/db/open_database.dart';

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
    this.reminder,
    this.push,
  );

  /// Opens the encrypted database and wires the API clients for [config].
  ///
  /// Throws [KeyStoreException] if the secure storage cannot be read: nothing is deleted, the app
  /// offers to retry. Throws [DatabaseLockedException] with a [KeyRecovery] if the database is
  /// there but its key is not: the app asks to sign in (ADR-0042 p. 8). [onDatabaseReset] reports a
  /// database deleted for a lost key; [onSyncError]
  /// reports unexpected errors of the sync and the field screens. [lock] makes sync sessions and
  /// refreshes wait for a background task's and [background] schedules the upload task
  /// (ADR-0022). [appVersion] goes with every request and is compared with the minimum version
  /// (ADR-0044); null — not told, never «update the app». [language] gives the reminder its texts
  /// (ADR-0094 p. 9); null — English. With [messaging] and [pushNotices] the app receives push
  /// (ADR-0116); the token goes with the language of [language]. [storeUrl] is the store page of a
  /// host app for «Update the app» (ADR-0145 p. 8). Other parameters replace platform parts in tests.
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
    AppPhotos? photos,
    SessionLock? lock,
    BackgroundTasks? background,
    Notifications? notifications,
    HttpClientAdapter? http,
    String? appVersion,
    LanguageController? language,
    PushMessaging? messaging,
    PushNotices? pushNotices,
    Uri? storeUrl,
  }) async {
    loadTimeZones();
    final secrets = store ?? SecureStore();
    final directory = dataDirectory ?? await getApplicationSupportDirectory();
    final file = File('${directory.path}/sfa.db');
    final registration = device ?? PlatformDeviceRegistration(secrets);
    final AppDatabase database;
    try {
      database = await openDatabase(file, secrets, onReset: onDatabaseReset);
    } on DatabaseLockedException catch (locked) {
      final dio = createDio(config.apiBaseUrl);
      if (http != null) dio.httpClientAdapter = http;
      throw DatabaseLockedException(
        locked.dbId,
        KeyRecovery(
          http: dio,
          store: secrets,
          device: registration,
          database: file,
          dbId: locked.dbId,
          onReset: onDatabaseReset,
        ),
      );
    }
    final core = _Core(
      config,
      database,
      secrets,
      device: registration,
      onSyncError: onSyncError,
      lock: lock,
      photosDirectory: Directory('${directory.path}/photos'),
      http: http,
      dbId: DatabaseId(file).read(),
      appVersion: appVersion,
    );
    final reminder = notifications == null
        ? null
        : EndOfDayReminder(
            database,
            notifications,
            onError: onSyncError,
            strings: language?.strings,
          );
    // The chat open on the screen: its pushes are not shown (ADR-0116 p. 9).
    final presence = ChatPresence();
    final data = FieldData(database, appVersion: appVersion);
    final work = FieldWork(
      data: data,
      orders: OrderData(database, data),
      visits: VisitStore(database),
      team: TeamData(database),
      location: Geolocation(
        location ?? const GeolocatorPlatformLocation(),
        log: LocationLog(database, onError: onSyncError),
      ),
      camera: camera ?? const PluginCameraSource(),
      gallery: gallery ?? const PluginGallerySource(),
      photos:
          photos ??
          AppPhotos(
            journal: CaptureJournal(File('${directory.path}/camera_frames')),
            strings: () => language?.strings() ?? _english,
          ),
      photosDirectory: Directory('${directory.path}/photos'),
      onError: onSyncError,
      storeUrl: storeUrl,
      // ADR-0042 p. 9: the test hook of acceptance S3-9, only in the staging build.
      deleteDatabaseKey: config.stagingBuild ? secrets.forgetAllForTest : null,
      about: AboutApp(
        device: registration,
        environment: config.sentryEnvironment,
        apiBaseUrl: config.apiBaseUrl,
      ),
      messenger: (session) => Messenger(
        api: FallbackClient(core.apiDio),
        projectId: session.project.id,
        userId: session.user.id,
        onError: onSyncError,
        presence: presence,
        storage: core.storageDio,
        // Photos and files wait here until their message is on the server (ADR-0114 p. 2).
        uploads: Directory('${directory.path}/chat_uploads'),
        realtime: ChatRealtime(
          uri: realtimeUri(config.apiBaseUrl),
          projectId: session.project.id,
          token: core.auth.accessToken,
          refreshToken: core.auth.refresh,
        ),
      ),
      notifications: notifications == null
          ? null
          : NotificationSettings(
              store: PushSettingsStore(
                database,
                core.apiDio,
                onError: onSyncError,
              ),
              osEnabled: notifications.enabled,
              requestOs: () async {
                await reminder!.ask(request: true);
                return notifications.enabled();
              },
              openOsSettings: openAppSettings,
            ),
      tiles: switch (config.stadiaMapsApiKey) {
        final key? => MapTiles(
          apiKey: key,
          cacheDirectory: '${directory.path}/map_tiles',
        ),
        null => null,
      },
    );
    // Frames of a series the app was killed on (ADR-0147 p. 4): no camera is open yet.
    unawaited(work.photos.journal.cleanUp(onError: onSyncError));
    return AppDependencies._(
      database,
      core.auth,
      MobileApi(core.apiDio),
      core.sync,
      work,
      core.dios,
      background,
      reminder,
      messaging == null || pushNotices == null
          ? null
          : PushService(
              messaging: messaging,
              tokens: ApiPushTokens(FallbackClient(core.apiDio)),
              notices: pushNotices,
              presence: presence,
              platform: Platform.isIOS ? 'ios' : 'android',
              locale: () => (language?.strings() ?? _english).localeName,
              sync: core.sync.sync,
              onError: onSyncError,
            ),
    );
  }

  static final _english = lookupAppLocalizations(const Locale('en'));

  final AppDatabase database;
  final AuthRepository auth;

  /// Client of the authorised mobile API.
  final MobileApi api;

  final SyncService sync;

  /// What the field screens work with.
  final FieldWork work;

  /// Background tasks of the OS (ADR-0022); null in tests without them.
  final BackgroundTasks? background;

  /// The reminder at the end of the day (ADR-0046); null in tests without notifications.
  final EndOfDayReminder? reminder;

  /// Push (ADR-0116); null without Firebase (a build without its config, tests).
  final PushService? push;

  final List<Dio> _dios;

  Future<void> dispose() async {
    await push?.dispose();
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
    Directory? photosDirectory,
    String? dbId,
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
    KeyBackup? backup;
    if (version != null) authDio.interceptors.add(version);
    auth = AuthRepository(
      api: FallbackClient(authDio),
      store: secrets,
      database: database,
      onSignedIn: () => backup?.signedIn(),
      device: device ?? PlatformDeviceRegistration(secrets),
      lock: lock,
      photosDirectory: photosDirectory,
    );
    // Authorised endpoints (sync from slice 1): access token, refresh on 401.
    apiDio = createDio(config.apiBaseUrl);
    if (http != null) apiDio.httpClientAdapter = http;
    if (version != null) apiDio.interceptors.add(version);
    apiDio.interceptors.add(AuthInterceptor(auth, apiDio));
    // Presigned uploads to the photo storage: absolute URLs, no auth header, no JSON default.
    storageDio = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 10),
        sendTimeout: const Duration(seconds: 60),
        receiveTimeout: const Duration(seconds: 30),
      ),
    );
    if (storageHttp != null) storageDio.httpClientAdapter = storageHttp;
    // ADR-0042 p. 7: the copy of the database key goes with the first full sync session.
    backup = dbId == null
        ? null
        : KeyBackup(
            dbId: dbId,
            store: secrets,
            api: apiDio,
            onError: onSyncError,
          );
    sync = SyncService(
      database: database,
      api: apiDio,
      storage: storageDio,
      onError: onSyncError,
      lock: lock,
      keyBackup: backup,
      appVersion: appVersion,
      // Inside the photos directory: a wipe empties it (ADR-0038 p. 4).
      examplesDirectory: photosDirectory == null
          ? null
          : Directory('${photosDirectory.path}/task_examples'),
    );
    dios = [authDio, apiDio, storageDio];
  }

  late final AuthRepository auth;
  late final Dio apiDio;

  /// Presigned uploads and downloads of the photo storage.
  late final Dio storageDio;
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
        photosDirectory: Directory('${directory.path}/photos'),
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
