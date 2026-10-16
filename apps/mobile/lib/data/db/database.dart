import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';

part 'database.g.dart';

/// The signed-in user. One row: the device holds data of one user (RFC-1).
@DataClassName('UserRow')
class Users extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get email => text()();

  @override
  Set<Column> get primaryKey => {id};
}

/// The user's project, from the sign-in response (ADR-0002). One row: one project per user.
@DataClassName('ProjectRow')
class Projects extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();

  @override
  Set<Column> get primaryKey => {id};
}

/// The local database could not be decrypted with the given key (SQLITE_NOTADB).
///
/// Other SQLite errors (full disk, I/O, locked file) are not this: they are rethrown as they are,
/// so that nobody deletes a database that is only temporarily unreadable.
class DatabaseKeyException implements Exception {
  const DatabaseKeyException();

  /// SQLite result code «file is not a database»: wrong key or not an SQLCipher file.
  static const notADatabase = 26;

  // No cause in the message: the failing statement may contain the key.
  @override
  String toString() => 'DatabaseKeyException: wrong key or not a database';
}

/// Local database: SQLite via drift, encrypted with SQLCipher (RFC-1 «Данные на устройстве»).
@DriftDatabase(tables: [Users, Projects])
class AppDatabase extends _$AppDatabase {
  AppDatabase(super.e);

  /// Opens the encrypted database [file] with [keyHex] (64 hex chars, 256 bits).
  ///
  /// Throws [DatabaseKeyException] if the file cannot be read with this key, and [StateError] if
  /// the SQLite build has no SQLCipher (an unencrypted database must never be created).
  static Future<AppDatabase> open(File file, String keyHex) async {
    if (!RegExp(r'^[0-9a-f]{64}$').hasMatch(keyHex)) {
      throw ArgumentError.value(
        '<hidden>',
        'keyHex',
        'expected 64 lowercase hex chars',
      );
    }
    final db = AppDatabase(
      NativeDatabase(
        file,
        setup: (raw) {
          final cipher = raw.select('PRAGMA cipher_version');
          if (cipher.isEmpty) {
            throw StateError(
              'SQLite is built without SQLCipher: refusing to open the database',
            );
          }
          // Raw key: SQLCipher skips key derivation, the key is already random.
          raw.execute("PRAGMA key = \"x'$keyHex'\"");
          // Fails right here with "file is not a database" when the key is wrong.
          raw.select('SELECT count(*) FROM sqlite_master');
        },
      ),
    );
    try {
      await db.customSelect('SELECT 1').get();
    } on SqliteException catch (e) {
      await db.close();
      if (e.resultCode == DatabaseKeyException.notADatabase) {
        throw const DatabaseKeyException();
      }
      rethrow;
    }
    return db;
  }

  @override
  int get schemaVersion => 1;

  /// Replaces the stored user and project after sign-in.
  Future<void> saveSession(UserRow user, ProjectRow project) =>
      transaction(() async {
        await delete(users).go();
        await delete(projects).go();
        await into(users).insert(user);
        await into(projects).insert(project);
      });

  /// The stored user and project, or null if there are none.
  Future<(UserRow, ProjectRow)?> loadSession() async {
    final user = await select(users).getSingleOrNull();
    final project = await select(projects).getSingleOrNull();
    if (user == null || project == null) return null;
    return (user, project);
  }
}
