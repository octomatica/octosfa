import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/api/http.dart';
import 'package:sfa/auth/auth_errors.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/db/database_id.dart';
import 'package:sfa/data/db/open_database.dart';
import 'package:sfa/security/key_recovery.dart';
import 'package:sfa/security/secure_store.dart';

import '../helpers/fake_api.dart';

/// S3-9 on the phone (ADR-0042 p. 8): the database is there, its key is not; the user signs in and
/// the key comes back from the server, or the database is replaced by a clean one.
/// Refusal of `GET /db-keys/{db_id}` (ADR-0042 p. 8).
Map<String, Object?> refused(int status, String code) => {
  ...error(status, 'refused'),
  'code': code,
};

void main() {
  late Directory dir;
  late File file;
  late SecureStore store;
  late FakeApi api;
  late String dbId;
  late String key;
  late List<String> resets;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_key_recovery_test');
    file = File('${dir.path}/sfa.db');
    FlutterSecureStorage.setMockInitialValues({});
    store = SecureStore(const FlutterSecureStorage());
    final db = await openDatabase(file, store);
    await db.saveSession(
      const UserRow(id: 'old-user', name: 'Old', email: 'old@example.test'),
      const ProjectRow(id: 'p', name: 'Unsent visits here'),
    );
    await db.close();
    dbId = DatabaseId(file).read()!;
    key = (await store.readDatabaseKey())!;
    // The secure storage is lost (a failed Keystore, an iPhone restored from a backup).
    await store.forgetAllForTest();
    api = FakeApi();
    api.routes[loginPath] = (_, _) =>
        FakeReply(200, loginBody(access: 'access-new', refresh: 'refresh-new'));
    resets = [];
  });

  tearDown(() => dir.deleteSync(recursive: true));

  KeyRecovery recovery() => KeyRecovery(
    http: createDio('http://api.test')..httpClientAdapter = api,
    store: store,
    device: FakeDevice(),
    database: file,
    dbId: dbId,
    onReset: resets.add,
  );

  Future<(UserRow, ProjectRow)?> stored() async {
    final db = await AppDatabase.open(file, (await store.readDatabaseKey())!);
    try {
      return await db.loadSession();
    } finally {
      await db.close();
    }
  }

  test('the copy opens the database: the key is back, the data stays, the user is signed in', () async {
    api.routes[dbKeyPath(dbId)] = (_, _) => FakeReply(200, {'key': key});

    final session = await recovery().signIn(' field@example.test ', 'secret');

    expect(session.user.id, userId);
    final get = api.requests.last;
    expect(get.path, dbKeyPath(dbId));
    expect(get.method, 'GET');
    expect(get.headers['Authorization'], 'Bearer access-new');
    expect(await store.readDatabaseKey(), key);
    expect(await store.readRefreshToken(), 'refresh-new');
    expect(DatabaseId(file).read(), dbId);
    expect(resets, isEmpty);
    // saveSession switched to the signed-in user; the database itself is the old one.
    expect((await stored())?.$1.id, userId);
  });

  test(
    'no copy on the server (404): a clean database, reported, signed in',
    () async {
      api.routes[dbKeyPath(dbId)] = (_, _) =>
          FakeReply(404, refused(404, 'db_key_not_found'));

      await recovery().signIn('field@example.test', 'secret');

      expect(resets, ['key_not_recovered']);
      expect(await store.readDatabaseKey(), allOf(isNotNull, isNot(key)));
      expect(DatabaseId(file).read(), allOf(isNotNull, isNot(dbId)));
      expect(await store.readRefreshToken(), 'refresh-new');
      expect((await stored())?.$2.name, 'Demo Merch');
    },
  );

  test(
    'a copy that does not open the database: a clean database, reported',
    () async {
      api.routes[dbKeyPath(dbId)] = (_, _) =>
          FakeReply(200, {'key': 'ef' * 32});

      await recovery().signIn('field@example.test', 'secret');

      expect(resets, ['key_copy_mismatch']);
      expect(await store.readRefreshToken(), 'refresh-new');
      expect((await stored())?.$1.id, userId);
    },
  );

  test('a malformed copy is not written to the storage', () async {
    api.routes[dbKeyPath(dbId)] = (_, _) => FakeReply(200, {'key': 'XYZ'});

    await recovery().signIn('field@example.test', 'secret');

    expect(resets, ['key_copy_mismatch']);
    expect(await store.readDatabaseKey(), matches(RegExp(r'^[0-9a-f]{64}$')));
  });

  for (final (name, reply, failure) in [
    ('no network', const FakeReply.offline(), LoginFailure.offline),
    (
      'another user of this database has a live copy (409)',
      FakeReply(409, refused(409, 'other_user')),
      LoginFailure.otherUserData,
    ),
    (
      'a 404 without the code (a missing route, a proxy)',
      FakeReply(404, error(404, 'Route GET:/db-keys not found')),
      LoginFailure.unexpected,
    ),
    (
      'copies not configured (503)',
      FakeReply(503, error(503, 'off')),
      LoginFailure.unexpected,
    ),
    (
      'a server error',
      FakeReply(500, error(500, 'boom')),
      LoginFailure.unexpected,
    ),
  ]) {
    test('$name while asking for the key: nothing is deleted', () async {
      api.routes[dbKeyPath(dbId)] = (_, _) => reply;

      await expectLater(
        recovery().signIn('field@example.test', 'secret'),
        throwsA(
          isA<LoginException>().having((e) => e.failure, 'failure', failure),
        ),
      );
      expect(resets, isEmpty);
      expect(file.existsSync(), isTrue);
      expect(DatabaseId(file).read(), dbId);
      expect(await store.readDatabaseKey(), isNull);
    });
  }

  test('another user of this database: not signed in either', () async {
    api.routes[dbKeyPath(dbId)] = (_, _) =>
        FakeReply(409, refused(409, 'other_user'));

    await expectLater(
      recovery().signIn('field@example.test', 'secret'),
      throwsA(isA<LoginException>()),
    );
    expect(await store.readRefreshToken(), isNull);
  });

  test('a refused sign-in asks for nothing and deletes nothing', () async {
    api.routes[loginPath] = (_, _) =>
        FakeReply(401, error(401, 'Invalid email or password'));

    await expectLater(
      recovery().signIn('field@example.test', 'wrong'),
      throwsA(
        isA<LoginException>().having(
          (e) => e.failure,
          'failure',
          LoginFailure.invalidCredentials,
        ),
      ),
    );
    expect(api.count(dbKeyPath(dbId)), 0);
    expect(file.existsSync(), isTrue);
    expect(await store.readRefreshToken(), isNull);
  });
}
