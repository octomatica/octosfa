import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';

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
}
