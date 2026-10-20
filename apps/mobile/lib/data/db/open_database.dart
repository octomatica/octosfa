import 'dart:io';

import '../../security/key_recovery.dart';
import '../../security/secure_store.dart';
import 'database.dart';
import 'database_id.dart';

/// Opens the local database with its key from the secure storage (ADR-0012, ADR-0042 p. 8).
///
/// - The storage cannot be read: [KeyStoreException], nothing is touched; the app offers to retry.
/// - No database file: a new database with a new id ([DatabaseId]) and a key.
/// - The file exists but its key is missing or does not open it (SQLITE_NOTADB): with its id the
///   database can be recovered from the server copy of the key, so nothing is deleted and
///   [DatabaseLockedException] asks for a sign-in ([KeyRecovery]). Without an id there is nothing
///   to recover with: the database is deleted together with the session secrets and [onReset]
///   reports why.
/// - Other SQLite errors (full disk, I/O) are rethrown and delete nothing.
/// - A database of a build before 3.9 gets its id here, while its key still opens it.
Future<AppDatabase> openDatabase(
  File file,
  SecureStore store, {
  void Function(String reason)? onReset,
}) async {
  final id = DatabaseId(file);
  final key = await store.readDatabaseKey();
  if (!file.existsSync()) {
    id.create();
    return AppDatabase.open(file, key ?? await store.createDatabaseKey());
  }
  if (key != null) {
    try {
      final database = await AppDatabase.open(file, key);
      id.readOrCreate();
      return database;
    } on DatabaseKeyException {
      return _locked(file, store, 'key_mismatch', onReset);
    }
  }
  return _locked(file, store, 'key_missing', onReset);
}

Future<AppDatabase> _locked(
  File file,
  SecureStore store,
  String reason,
  void Function(String reason)? onReset,
) async {
  final dbId = DatabaseId(file).read();
  if (dbId != null) throw DatabaseLockedException(dbId);
  await resetDatabase(file, store, reason, onReset);
  DatabaseId(file).create();
  return AppDatabase.open(file, await store.createDatabaseKey());
}

/// Deletes the database file with its id and the session secrets; [onReset] reports why. The only
/// way the app deletes a database for its key (ADR-0012 p. 2).
Future<void> resetDatabase(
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
  DatabaseId(file).delete();
  onReset?.call(reason);
}

/// The database file exists, but its key is not on the phone: sign in to get it back from the
/// server ([KeyRecovery], ADR-0042 p. 8). Nothing was deleted.
class DatabaseLockedException implements Exception {
  const DatabaseLockedException(this.dbId, [this.recovery]);

  final String dbId;

  /// Set by `AppDependencies.create`: the sign-in that brings the key back.
  final KeyRecovery? recovery;

  @override
  String toString() => 'DatabaseLockedException';
}
