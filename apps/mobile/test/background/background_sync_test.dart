import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/background/background_tasks.dart';
import 'package:sfa/background/background_sync.dart';
import 'package:sfa/app/dependencies.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/security/secure_store.dart';
import 'package:sfa/sync/app_version.dart';
import 'package:sfa/sync/process_ports.dart';

import '../helpers/fake_api.dart';
import '../helpers/fake_ports.dart';
import '../helpers/sync_harness.dart';

const _config = AppConfig(apiBaseUrl: 'http://api.test');
const _v1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

void main() {
  late Directory dir;
  late SyncHarness h;
  late FakePorts ports;
  late List<Object> errors;
  late List<String> skipped;
  late String key;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_background_test');
    h = await SyncHarness.create(dir);
    ports = FakePorts();
    errors = [];
    skipped = [];
    key = (await h.auth.store.readDatabaseKey())!;
  });

  tearDown(() => dir.deleteSync(recursive: true));

  /// A finished visit with a photo in the outbox, the server accepting both and serving one
  /// outlet in the pull; the app is closed.
  Future<void> visitWaiting() async {
    final photos = await h.addVisit(_v1, photos: 1);
    h.api.routes[pullPath] = (_, _) =>
        FakeReply(200, pullBody(records: [outletJson(outletId, name: 'New')]));
    h.api.routes[visitPath(_v1)] = (_, _) =>
        FakeReply(201, {'missing_photo_ids': photos});
    h.api.routes[uploadUrlPath(photos.single)] = (_, _) => FakeReply(200, {
      'uploaded': false,
      'url': 'https://storage.test/bucket/key.jpg?X-Amz-Signature=s',
      'headers': {'content-type': 'image/jpeg', 'content-length': '100'},
      'expires_at': '2026-10-16T09:15:00Z',
    });
    h.api.routes[completePath(photos.single)] = (_, _) => FakeReply(200, {
      'photo_id': photos.single,
      'uploaded_at': '2026-10-16T09:01:00Z',
      'expires_at': '2027-10-16T09:01:00Z',
    });
    await h.dispose();
    h.api.requests.clear();
  }

  Future<bool> run({
    SecureStore? store,
    String? appVersion,
    Future<void> Function(BackgroundDependencies deps)? afterSession,
  }) => backgroundSync(
    _config,
    appVersion: appVersion,
    afterSession: afterSession,
    ports: ports,
    store: store ?? h.auth.store,
    dataDirectory: dir,
    onSkipped: skipped.add,
    onError: (error, _) => errors.add(error),
    http: h.api,
    storageHttp: h.storage,
  );

  Future<List<OutboxRow>> outbox() async {
    final db = await AppDatabase.open(File('${dir.path}/sfa.db'), key);
    try {
      return await db.select(db.outbox).get();
    } finally {
      await db.close();
    }
  }

  test('S3-B1: without the app, the task pulls, then sends the visit and its photo', () async {
    await visitWaiting();
    final outlets = <String>[];

    expect(
      await run(
        afterSession: (deps) async => outlets.addAll(
          (await deps.database.select(deps.database.outlets).get()).map(
            (o) => o.name,
          ),
        ),
      ),
      isTrue,
    );

    // The pull came down before the app opened; the reminder hook saw it.
    expect(outlets, ['New']);
    expect(h.paths, [
      pullPath,
      visitPath(_v1),
      uploadUrlPath('$_v1-p0'),
      completePath('$_v1-p0'),
    ]);
    expect(h.api.count(refreshPath), 1);
    expect(h.storage.puts, hasLength(1));
    expect(await outbox(), isEmpty);
    expect(errors, isEmpty);
    expect(ports.names, isEmpty);
  });

  test('ADR-0044: an app older than the minimum still sends; requests tell its version', () async {
    await visitWaiting();
    h.api.routes[visitPath(_v1)] = (_, _) => const FakeReply(
      201,
      {
        'missing_photo_ids': ['$_v1-p0'],
      },
      {minAppVersionHeader: '2.0.0'},
    );

    expect(await run(appVersion: '1.0.0+1'), isTrue);

    expect(await outbox(), isEmpty);
    for (final r in h.api.requests) {
      expect(r.headers[appVersionHeader], '1.0.0+1', reason: r.path);
    }
    final db = await AppDatabase.open(File('${dir.path}/sfa.db'), key);
    try {
      final row = await (db.select(
        db.syncState,
      )..where((s) => s.key.equals(SyncState.minAppVersion))).getSingle();
      expect(row.value, '2.0.0');
    } finally {
      await db.close();
    }
    expect(errors, isEmpty);
  });

  test(
    'without network the OS is asked to run it again; the outbox stays',
    () async {
      await visitWaiting();
      h.api.routes[visitPath(_v1)] = (_, _) => const FakeReply.offline();

      expect(await run(), isFalse);

      expect(await outbox(), hasLength(2));
    },
  );

  test(
    'the app is alive: it sends the outbox, the task opens nothing',
    () async {
      await visitWaiting();
      final app = (await PortService.start(
        ports,
        appSyncPort,
        (_) async => true,
      ))!;

      expect(await run(), isTrue);

      expect(h.api.requests, isEmpty);
      expect(await outbox(), hasLength(2));
      app.stop();
    },
  );

  test('the app answers that something is left: retry', () async {
    await visitWaiting();
    final app = (await PortService.start(
      ports,
      appSyncPort,
      (_) async => false,
    ))!;

    expect(await run(), isFalse);
    app.stop();
  });

  test(
    'the app failed to answer: retry, no second connection next to it',
    () async {
      await visitWaiting();
      final app = (await PortService.start(
        ports,
        appSyncPort,
        (_) async => throw StateError('app sync failed'),
      ))!;

      expect(await run(), isFalse);

      expect(h.api.requests, isEmpty);
      app.stop();
    },
  );

  test('a session of the app holds the lock: the task waits for it', () async {
    await visitWaiting();
    final release = Completer<void>();
    final app = SessionLock(ports).run(() => release.future);
    await pumpEventQueue();

    var done = false;
    final task = run().then((r) => done = r);
    await Future<void>.delayed(const Duration(milliseconds: 200));
    expect(done, isFalse);
    expect(h.api.requests, isEmpty);

    release.complete();
    await app;
    await task;
    expect(done, isTrue);
    expect(await outbox(), isEmpty);
  });

  test('signed out: nothing to send, done', () async {
    await visitWaiting();
    await h.auth.store.deleteRefreshToken();

    expect(await run(), isTrue);
    expect(h.api.requests, isEmpty);
  });

  test(
    'the refresh is rejected during the task: done, the outbox stays',
    () async {
      await visitWaiting();
      h.api.routes[refreshPath] = (_, _) =>
          FakeReply(401, error(401, 'revoked'));

      expect(await run(), isTrue);
      expect(await outbox(), hasLength(2));
    },
  );

  group('ADR-0022 p. 4: the database is never deleted nor created', () {
    test('no database: done, none created, reported', () async {
      await h.dispose();
      for (final f in dir.listSync()) {
        f.deleteSync(recursive: true);
      }

      expect(await run(), isTrue);
      expect(File('${dir.path}/sfa.db').existsSync(), isFalse);
      expect(skipped, ['database_missing']);
    });

    test('no key: done, database and its outbox kept, reported', () async {
      await visitWaiting();
      FlutterSecureStorage.setMockInitialValues({
        'auth.refresh_token': 'refresh-2',
      });

      expect(await run(), isTrue);

      expect(skipped, ['key_missing']);
      expect(await h.auth.store.readDatabaseKey(), isNull);
      FlutterSecureStorage.setMockInitialValues({'db.key': key});
      expect(await outbox(), hasLength(2));
    });

    test('a wrong key: done, database kept, reported', () async {
      await visitWaiting();
      FlutterSecureStorage.setMockInitialValues({
        'db.key': 'f' * 64,
        'auth.refresh_token': 'refresh-2',
      });

      expect(await run(), isTrue);

      expect(skipped, ['key_mismatch']);
      expect(await outbox(), hasLength(2));
    });

    test('the key store cannot be read: retry, nothing touched', () async {
      await visitWaiting();

      expect(await run(store: SecureStore(_FailingStorage())), isFalse);

      expect(errors.single, isA<KeyStoreException>());
      expect(await outbox(), hasLength(2));
    });
  });
}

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
