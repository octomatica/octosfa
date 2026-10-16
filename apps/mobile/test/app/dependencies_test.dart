import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/dependencies.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/security/secure_store.dart';

import '../helpers/fake_api.dart';

void main() {
  late Directory dir;

  setUp(() {
    dir = Directory.systemTemp.createTempSync('sfa_deps_test');
    FlutterSecureStorage.setMockInitialValues({});
  });

  tearDown(() => dir.deleteSync(recursive: true));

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

    final db = await openDatabase(file, store);

    expect(await db.loadSession(), isNull);
    expect(await store.readRefreshToken(), isNull);
    expect(await store.installationId(), installation);
    await db.close();
  });
}
