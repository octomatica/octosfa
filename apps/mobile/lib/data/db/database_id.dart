import 'dart:io';

import 'package:uuid/uuid.dart';

/// The open id of the local database file (`db_id`, ADR-0012 p. 2, ADR-0042 p. 6): a UUID in a
/// file next to the database, `sfa.db.id` for `sfa.db`. Not a secret: the server keeps the copy of
/// the database key under it. It lives outside the secure storage on purpose: the installation id
/// is lost together with the key, this file travels with the database (an iPhone restored from a
/// backup).
class DatabaseId {
  DatabaseId(File database) : _file = File('${database.path}.id');

  final File _file;

  static final _uuid = RegExp(
    r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  );

  /// The stored id, or null if there is none (a database of a build before 3.9) or it is damaged.
  String? read() {
    if (!_file.existsSync()) return null;
    final id = _file.readAsStringSync().trim();
    return _uuid.hasMatch(id) ? id : null;
  }

  /// A new id for a new database; replaces the old one.
  String create() {
    final id = const Uuid().v4();
    _file.writeAsStringSync(id, flush: true);
    return id;
  }

  /// The stored id, created if missing (the key still opens the database).
  String readOrCreate() => read() ?? create();

  void delete() {
    if (_file.existsSync()) _file.deleteSync();
  }
}
