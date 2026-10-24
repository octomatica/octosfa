import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/dependencies.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/db/database_id.dart';
import 'package:sfa/reminders/end_of_day_reminder.dart';
import 'package:sfa/security/secure_store.dart';

import '../helpers/fake_api.dart';
import '../helpers/push.dart';

void main() {
  late Directory dir;

  setUp(() {
    dir = Directory.systemTemp.createTempSync('sfa_deps_test');
    FlutterSecureStorage.setMockInitialValues({});
  });

  tearDown(() => dir.deleteSync(recursive: true));

  test('push only with FCM and the notifications; the token goes over the '
      'API (ADR-0116)', () async {
    final store = SecureStore(const FlutterSecureStorage());
    final api = FakeApi();
    final without = await AppDependencies.create(
      const AppConfig(apiBaseUrl: 'http://api.test'),
      store: store,
      dataDirectory: dir,
      device: FakeDevice(),
    );
    expect(without.push, isNull);
    await without.dispose();

    final deps = await AppDependencies.create(
      const AppConfig(apiBaseUrl: 'http://api.test'),
      store: store,
      dataDirectory: dir,
      device: FakeDevice(),
      http: api,
      messaging: FakeMessaging(),
      pushNotices: FakeNotices(),
    );
    expect(deps.push, isNotNull);
    expect(deps.push!.presence.current, isNull);
    await deps.dispose();
  });

  test(
    'creates the encrypted database with a key from the secure storage',
    () async {
      final store = SecureStore(const FlutterSecureStorage());
      final deps = await AppDependencies.create(
        const AppConfig(apiBaseUrl: 'http://api.test'),
        store: store,
        dataDirectory: dir,
        device: FakeDevice(),
      );
      expect(await deps.auth.restore(), isNull);
      expect(deps.api.fallback, isNotNull);
      await deps.dispose();

      final key = await store.databaseKey();
      expect(key, matches(RegExp(r'^[0-9a-f]{64}$')));
      final db = await AppDatabase.open(File('${dir.path}/sfa.db'), key);
      await db.close();
    },
  );

  test(
    'other SQLite errors do not delete anything (only a wrong key does)',
    () async {
      // A directory where the database file should be: SQLite cannot open it (not NOTADB).
      final file = File('${dir.path}/sfa.db');
      Directory(file.path).createSync();
      final store = SecureStore(const FlutterSecureStorage());
      await store.writeRefreshToken('refresh-1');

      await expectLater(
        openDatabase(file, store),
        throwsA(isNot(isA<DatabaseKeyException>())),
      );
      expect(Directory(file.path).existsSync(), isTrue);
      expect(await store.readRefreshToken(), 'refresh-1');
    },
  );

  test('a database unreadable with the stored key is replaced, the session secrets are dropped', () async {
    final file = File('${dir.path}/sfa.db');
    final foreign = await AppDatabase.open(file, 'ab' * 32);
    await foreign.saveSession(
      const UserRow(id: 'u', name: 'n', email: 'e'),
      const ProjectRow(id: 'p', name: 'Lost'),
    );
    await foreign.close();
    final store = SecureStore(const FlutterSecureStorage());
    await store.writeRefreshToken('refresh-1');
    final installation = await store.installationId();
    await store.createDatabaseKey();

    final reasons = <String>[];
    final db = await openDatabase(file, store, onReset: reasons.add);

    expect(await db.loadSession(), isNull);
    expect(await store.readRefreshToken(), isNull);
    expect(await store.installationId(), installation);
    expect(reasons, ['key_mismatch']);
    await db.close();
  });

  test(
    'a new database gets its open id next to the file (ADR-0042 p. 6)',
    () async {
      final file = File('${dir.path}/sfa.db');
      final store = SecureStore(const FlutterSecureStorage());
      final db = await openDatabase(file, store);
      await db.close();
      final id = DatabaseId(file).read();
      expect(id, matches(RegExp(r'^[0-9a-f-]{36}$')));

      final again = await openDatabase(file, store);
      await again.close();
      expect(DatabaseId(file).read(), id);
    },
  );

  test(
    'a database of a build before 3.9 gets an id while its key still opens it',
    () async {
      final file = File('${dir.path}/sfa.db');
      final store = SecureStore(const FlutterSecureStorage());
      final legacy = await AppDatabase.open(
        file,
        await store.createDatabaseKey(),
      );
      await legacy.close();
      expect(DatabaseId(file).read(), isNull);

      final db = await openDatabase(file, store);
      await db.close();
      expect(DatabaseId(file).read(), isNotNull);
    },
  );

  test(
    'S3-9: a database without its key but with its id is kept for recovery',
    () async {
      final file = File('${dir.path}/sfa.db');
      final store = SecureStore(const FlutterSecureStorage());
      final old = await openDatabase(file, store);
      await old.saveSession(
        const UserRow(id: 'u', name: 'n', email: 'e'),
        const ProjectRow(id: 'p', name: 'Kept'),
      );
      await old.close();
      final id = DatabaseId(file).read();
      await store.forgetAllForTest();

      final reasons = <String>[];
      await expectLater(
        openDatabase(file, store, onReset: reasons.add),
        throwsA(
          isA<DatabaseLockedException>().having((e) => e.dbId, 'dbId', id),
        ),
      );
      await expectLater(
        AppDependencies.create(
          const AppConfig(apiBaseUrl: 'http://api.test'),
          store: store,
          dataDirectory: dir,
          device: FakeDevice(),
          onDatabaseReset: reasons.add,
        ),
        throwsA(
          isA<DatabaseLockedException>().having(
            (e) => e.recovery,
            'recovery',
            isNotNull,
          ),
        ),
      );
      expect(reasons, isEmpty);
      expect(file.existsSync(), isTrue);
      expect(await store.readDatabaseKey(), isNull);
    },
  );

  test('S3-9: a wrong key with the id is kept for recovery too', () async {
    final file = File('${dir.path}/sfa.db');
    final store = SecureStore(const FlutterSecureStorage());
    final db = await openDatabase(file, store);
    await db.close();
    await store.writeDatabaseKey('cd' * 32);

    await expectLater(
      openDatabase(file, store),
      throwsA(isA<DatabaseLockedException>()),
    );
    expect(file.existsSync(), isTrue);
  });

  test(
    'a database file without its key and without an id: deleted and reported',
    () async {
      final file = File('${dir.path}/sfa.db');
      final store = SecureStore(const FlutterSecureStorage());
      final old = await openDatabase(file, store);
      await old.saveSession(
        const UserRow(id: 'u', name: 'n', email: 'e'),
        const ProjectRow(id: 'p', name: 'Lost'),
      );
      await old.close();
      final oldId = DatabaseId(file).read();
      DatabaseId(file).delete();
      await store.deleteSessionSecrets();

      final reasons = <String>[];
      final db = await openDatabase(file, store, onReset: reasons.add);

      expect(reasons, ['key_missing']);
      expect(await db.loadSession(), isNull);
      expect(await store.readDatabaseKey(), isNotNull);
      expect(DatabaseId(file).read(), allOf(isNotNull, isNot(oldId)));
      await db.close();
    },
  );

  test(
    'the test hook of deleting the key exists only in the staging build',
    () async {
      for (final staging in [false, true]) {
        final deps = await AppDependencies.create(
          AppConfig(apiBaseUrl: 'http://api.test', stagingBuild: staging),
          store: SecureStore(const FlutterSecureStorage()),
          dataDirectory: dir,
          device: FakeDevice(),
        );
        expect(deps.work.deleteDatabaseKey != null, staging);
        await deps.dispose();
      }
      expect(
        AppConfig.parse(
          'https://api.example.test',
          sentryEnvironment: 'staging',
          flavor: 'staging',
        ).stagingBuild,
        isTrue,
      );
      expect(AppConfig.parse('https://api.example.test').stagingBuild, isFalse);
    },
  );

  test('«Notifications» of the settings only with the OS notifications; turning them on '
      'counts as the one question (ADR-0119)', () async {
    final none = await AppDependencies.create(
      const AppConfig(apiBaseUrl: 'http://api.test'),
      store: SecureStore(const FlutterSecureStorage()),
      dataDirectory: dir,
      device: FakeDevice(),
    );
    expect(none.work.notifications, isNull);
    await none.dispose();

    final os = _Notifications();
    final deps = await AppDependencies.create(
      const AppConfig(apiBaseUrl: 'http://api.test'),
      store: SecureStore(const FlutterSecureStorage()),
      dataDirectory: dir,
      device: FakeDevice(),
      notifications: os,
    );
    final settings = deps.work.notifications!;
    expect(await settings.osEnabled(), isFalse);
    expect(await settings.requestOs(), isTrue);
    expect(os.requests, 1);
    expect(await deps.reminder!.shouldAsk(), isFalse);
    await deps.dispose();
  });

  test('map tiles only with a key; their cache is in the data directory '
      '(ADR-0048)', () async {
    for (final key in [null, 'k-1']) {
      final deps = await AppDependencies.create(
        AppConfig(apiBaseUrl: 'http://api.test', stadiaMapsApiKey: key),
        store: SecureStore(const FlutterSecureStorage()),
        dataDirectory: dir,
        device: FakeDevice(),
      );
      final tiles = deps.work.tiles;
      expect(tiles?.apiKey, key);
      if (tiles != null) {
        expect(tiles.cacheDirectory, '${dir.path}/map_tiles');
      }
      await deps.dispose();
    }
  });

  test(
    'S1-M3: the key storage fails — nothing is deleted, no new key',
    () async {
      final file = File('${dir.path}/sfa.db');
      final good = SecureStore(const FlutterSecureStorage());
      final db = await openDatabase(file, good);
      await db.saveSession(
        const UserRow(id: 'u', name: 'n', email: 'e'),
        const ProjectRow(id: 'p', name: 'Kept'),
      );
      await db.close();
      await good.writeRefreshToken('refresh-1');
      final key = await good.readDatabaseKey();

      final failing = SecureStore(_FailingStorage());
      final reasons = <String>[];
      await expectLater(
        openDatabase(file, failing, onReset: reasons.add),
        throwsA(isA<KeyStoreException>()),
      );
      await expectLater(
        AppDependencies.create(
          const AppConfig(apiBaseUrl: 'http://api.test'),
          store: failing,
          dataDirectory: dir,
          device: FakeDevice(),
        ),
        throwsA(isA<KeyStoreException>()),
      );

      expect(reasons, isEmpty);
      expect(file.existsSync(), isTrue);
      expect(await good.readDatabaseKey(), key);
      expect(await good.readRefreshToken(), 'refresh-1');
      final reopened = await openDatabase(file, good);
      expect((await reopened.loadSession())?.$2.name, 'Kept');
      await reopened.close();
    },
  );

  test(
    'Android storage errors do not erase the secrets (resetOnError: false)',
    () {
      expect(
        SecureStore.platformStorage.aOptions.toMap()['resetOnError'],
        'false',
      );
    },
  );
}

/// The OS storage failing like a broken Android Keystore.
class _FailingStorage extends FlutterSecureStorage {
  @override
  Future<String?> read({
    required String key,
    AppleOptions? iOptions,
    AndroidOptions? aOptions,
    LinuxOptions? lOptions,
    WebOptions? webOptions,
    AppleOptions? mOptions,
    WindowsOptions? wOptions,
  }) => throw PlatformException(code: 'KeyStoreError', message: 'secret');
}

/// The OS that allows notifications once asked.
class _Notifications implements Notifications {
  int requests = 0;

  @override
  Future<void> schedule(
    int id,
    DateTime at,
    String title,
    String body, {
    required String channel,
    required String channelDescription,
  }) async {}

  @override
  Future<void> cancel(int id) async {}

  @override
  Future<bool> requestPermission() async {
    requests++;
    return true;
  }

  @override
  Future<bool> enabled() async => requests > 0;
}
