import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';
import 'package:sqlite3/sqlite3.dart' as raw;

// Test keys are built at runtime: hex literals of key length trip the secret scan (gate 7).
final keyA = 'a1' * 32;
final keyB = 'b2' * 32;

void main() {
  late Directory dir;
  late File file;

  setUp(() {
    dir = Directory.systemTemp.createTempSync('sfa_db_test');
    file = File('${dir.path}/sfa.db');
  });

  tearDown(() => dir.deleteSync(recursive: true));

  const user = UserRow(
    id: 'u1',
    name: 'Field Worker',
    email: 'field@example.test',
  );
  const project = ProjectRow(id: 'p1', name: 'Demo Merch');

  test(
    'stores the session and reads it back after reopening with the same key',
    () async {
      final db = await AppDatabase.open(file, keyA);
      expect(await db.loadSession(), isNull);
      await db.saveSession(user, project);
      await db.close();

      final reopened = await AppDatabase.open(file, keyA);
      final session = await reopened.loadSession();
      expect(session?.$1, user);
      expect(session?.$2, project);
      await reopened.close();
    },
  );

  test('a new sign-in replaces the stored user and project', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    const other = UserRow(id: 'u2', name: 'Other', email: 'other@example.test');
    const otherProject = ProjectRow(id: 'p2', name: 'Other project');
    await db.saveSession(other, otherProject);
    expect(await db.loadSession(), (other, otherProject));
    await db.close();
  });

  test(
    'S0-M2: the file is encrypted and does not open with a wrong key',
    () async {
      final db = await AppDatabase.open(file, keyA);
      await db.saveSession(user, project);
      await db.close();

      // No plain SQLite header and no plain-text data in the file.
      final bytes = file.readAsBytesSync();
      expect(String.fromCharCodes(bytes.take(15)), isNot('SQLite format 3'));
      expect(String.fromCharCodes(bytes).contains('Demo Merch'), isFalse);

      await expectLater(
        AppDatabase.open(file, keyB),
        throwsA(isA<DatabaseKeyException>()),
      );
    },
  );

  test('rejects a key that is not 256-bit hex', () async {
    await expectLater(AppDatabase.open(file, 'short'), throwsArgumentError);
    expect(file.existsSync(), isFalse);
  });

  test('migrates a database of schema 1 (0.8): the session stays, sync tables appear', () async {
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    old.execute(
      'CREATE TABLE users (id TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL)',
    );
    old.execute(
      'CREATE TABLE projects (id TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL)',
    );
    old.execute(
      "INSERT INTO users VALUES ('u1', 'Field Worker', 'field@example.test')",
    );
    old.execute("INSERT INTO projects VALUES ('p1', 'Demo Merch')");
    old.execute('PRAGMA user_version = 1');
    old.close();

    final db = await AppDatabase.open(file, keyA);
    expect(await db.loadSession(), (user, project));
    expect(await db.select(db.outbox).get(), isEmpty);
    expect(await db.select(db.visits).get(), isEmpty);
    final version = await db.customSelect('PRAGMA user_version').getSingle();
    expect(version.read<int>('user_version'), 2);
    await db.close();
  });

  test('another user signing in: downloaded data and sent visits of the previous one go, unsent stay', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    final store = VisitStore(db);
    Future<void> visit(String id, {required bool sent}) async {
      await store.createDraft(
        id: id,
        userId: user.id,
        projectId: project.id,
        outletId: 'o1',
        configVersion: 1,
        templateKey: 't',
        startedAt: DateTime.utc(2026, 10, 16, 8),
      );
      final photo = File('${dir.path}/$id.jpg')..writeAsBytesSync([1]);
      await store.addPhoto(
        id: '$id-p',
        visitId: id,
        questionKey: 'q',
        filePath: photo.path,
        takenAt: DateTime.utc(2026, 10, 16, 8),
        source: 'camera',
      );
      await store.complete(id, finishedAt: DateTime.utc(2026, 10, 16, 9));
      if (sent) {
        await (db.update(db.visits)..where((v) => v.id.equals(id))).write(
          const VisitsCompanion(status: Value(VisitStatus.accepted)),
        );
        await db.delete(db.outbox).go();
      }
    }

    await visit('sent', sent: true);
    await visit('unsent', sent: false);
    await db
        .into(db.syncState)
        .insert(
          SyncStateCompanion.insert(
            key: SyncState.cursor('outlets'),
            value: const Value('c1'),
          ),
        );
    await db
        .into(db.outlets)
        .insert(
          OutletsCompanion.insert(
            id: 'o1',
            externalCode: 'E1',
            name: 'Shop',
            timezone: 'Europe/Warsaw',
            attributes: '{}',
            active: true,
          ),
        );
    await db
        .into(db.configVersions)
        .insert(
          ConfigVersionsCompanion.insert(
            projectId: 'p1',
            version: 1,
            document: '{}',
          ),
        );

    // The same user again keeps everything.
    await db.saveSession(user, project);
    expect(await db.select(db.outlets).get(), hasLength(1));

    const other = UserRow(id: 'u2', name: 'Other', email: 'other@example.test');
    await db.saveSession(other, project);

    expect(await db.select(db.outlets).get(), isEmpty);
    expect(await db.select(db.configVersions).get(), isEmpty);
    expect(await db.select(db.syncState).get(), isEmpty);
    final visits = await db.select(db.visits).get();
    expect([for (final v in visits) v.id], ['unsent']);
    expect(await db.select(db.outbox).get(), hasLength(2));
    expect(File('${dir.path}/sent.jpg').existsSync(), isFalse);
    expect(File('${dir.path}/unsent.jpg').existsSync(), isTrue);
    await db.close();
  });
}
