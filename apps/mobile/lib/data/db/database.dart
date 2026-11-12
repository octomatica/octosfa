import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';

import 'order_tables.dart';
import 'sync_tables.dart';

export 'order_tables.dart';
export 'sync_tables.dart';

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
@DriftDatabase(
  tables: [
    Users,
    Projects,
    ConfigVersions,
    Outlets,
    Products,
    ProductLists,
    OutletAssortment,
    VisitPlans,
    LastPrices,
    VisitTasks,
    TeamMembers,
    TaskUploads,
    TaskChanges,
    Visits,
    VisitProducts,
    Answers,
    TaskResults,
    Photos,
    Outbox,
    SyncState,
    LocationPoints,
    ProductGroups,
    PriceLists,
    Prices,
    Warehouses,
    Stock,
    OutletOrderData,
    Orders,
    OrderDrafts,
    OrderDraftLines,
  ],
)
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
          // A background task may hold a write of its own connection for a moment (ADR-0022).
          raw.execute('PRAGMA busy_timeout = 5000');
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

  /// 1: user and project (0.8). 2: sync and outbox tables (1.8). 3: SKU, lists, assortment and
  /// the visit snapshot (2.11, ADR-0033 p. 7). 4: the visit plan (3.7, ADR-0045). 5: time of a
  /// rejection (3.13, ADR-0046). 6: cancel, correction and duration of a visit, photos the server
  /// awaits (3.11, ADR-0047 p. 4). 7: tasks, their results in a visit and task photos (4.10,
  /// ADR-0058 p. 7). 8: the supervisor's team, own outlets, whose plan, tasks set and changed on
  /// the phone (4.11, ADR-0059 p. 2). 9: last prices (5.13, ADR-0072). 10: the location log (L.5,
  /// ADR-0124 p. 5). 11: orders — the catalog, outlet data and accepted orders of the order streams,
  /// drafts with their lines, weight and VAT rate of SKU, public name of outlets (O.12, ADR-0131
  /// p. 8, ADR-0137 p. 1). 12: the prices of draft lines last seen, `order_drafts.prices_seen`
  /// (O.13, ADR-0138 p. 6). 13: the frozen body of a queued order and «may have reached the
  /// server», `order_drafts.body` and `send_attempted` (O.14, ADR-0139 p. 1, 3). Only additions:
  /// schema 7
  /// makes `photos.question_key` nullable, which SQLite does only by copying the table.
  @override
  int get schemaVersion => 13;

  @override
  MigrationStrategy get migration => MigrationStrategy(
    onCreate: (m) => m.createAll(),
    onUpgrade: (m, from, to) async {
      if (from < 2) {
        for (final table in <TableInfo>[
          configVersions,
          outlets,
          visits,
          answers,
          photos,
          outbox,
          syncState,
        ]) {
          await m.createTable(table);
        }
      }
      if (from < 3) {
        for (final table in <TableInfo>[
          products,
          productLists,
          outletAssortment,
          visitProducts,
        ]) {
          await m.createTable(table);
        }
        await m.createIndex(outletAssortmentListOutlet);
        // A table created at schema 2 above already has the column.
        if (from == 2) await m.addColumn(visits, visits.outletAttrs);
      }
      if (from < 4) {
        await m.createTable(visitPlans);
        await m.createIndex(visitPlansDate);
      }
      // A table created at schema 1 above already has the columns.
      if (from >= 2 && from < 5) {
        await m.addColumn(visits, visits.rejectedAt);
        await m.addColumn(photos, photos.rejectedAt);
        // Rejected before the column existed: their retention starts with this version.
        final now = DateTime.now().millisecondsSinceEpoch ~/ 1000;
        for (final table in ['visits', 'photos']) {
          await customStatement(
            "UPDATE $table SET rejected_at = ? WHERE status = 'rejected'",
            [now],
          );
        }
      }
      if (from >= 2 && from < 6) await _addVisitClosing(m);
      if (from < 7) {
        await m.createTable(visitTasks);
        await m.createTable(taskResults);
      }
      // A table created at schema 1 above is already of schema 7. Foreign keys are off here: they
      // are turned on in `beforeOpen`, after the migration, and nothing refers to `photos`.
      if (from >= 2 && from < 7) {
        await m.alterTable(TableMigration(photos, newColumns: [photos.taskId]));
      }
      if (from < 8) {
        await m.createTable(teamMembers);
        await m.createTable(taskUploads);
        await m.createTable(taskChanges);
      }
      // A build before schema 8 pulled without `team: true`: every outlet and plan on the phone is
      // the user's own (ADR-0056 p. 7, ADR-0059 p. 2). Tables created above already have the
      // columns: each is added only if missing.
      if (from < 8) {
        await _addMissing(m, outlets, [outlets.own]);
        if (await _addMissing(m, visitPlans, [visitPlans.userId])) {
          await customStatement(
            'UPDATE visit_plans SET user_id = (SELECT id FROM users LIMIT 1)',
          );
        }
      }
      if (from < 9) await m.createTable(lastPrices);
      if (from < 10) await m.createTable(locationPoints);
      if (from < 11) await _addOrders(m);
      // Schema 12 (ADR-0138 p. 6): the prices a draft's lines were last seen at. A database of
      // schema 11 made its `order_drafts` without the column; one migrated from earlier just made
      // the table with it.
      if (from == 11) await m.addColumn(orderDrafts, orderDrafts.pricesSeen);
      // Schema 13 (ADR-0139 p. 1, 3): the frozen body of a queued order and «may have reached the
      // server». A table made above at schema 11 or 12 already has them.
      if (from >= 11 && from < 13) {
        await _addMissing(m, orderDrafts, [
          orderDrafts.body,
          orderDrafts.sendAttempted,
        ]);
      }
    },
    beforeOpen: (_) => customStatement('PRAGMA foreign_keys = ON'),
  );

  /// Schema 11 (ADR-0137 p. 1): the order tables, the new columns of `products` and `outlets`, and
  /// the cursors of these two streams start over. A build before this one pulled them at stream
  /// version 2 and dropped the new fields; the server tells it no `scope_changed` any more, so the
  /// phone forgets its cursors itself and fetches both again with them (ADR-0131 p. 8).
  Future<void> _addOrders(Migrator m) async {
    for (final table in <TableInfo>[
      productGroups,
      priceLists,
      prices,
      warehouses,
      stock,
      outletOrderData,
      orders,
      orderDrafts,
      orderDraftLines,
    ]) {
      await m.createTable(table);
    }
    // `createTable` makes only the table; `createAll` of a new database also makes its indexes.
    // A table of an older schema step above may already have its index: made only if missing.
    final indexes = {
      for (final row in await customSelect(
        "SELECT name FROM sqlite_master WHERE type = 'index'",
      ).get())
        row.read<String>('name'),
    };
    for (final index in [pricesProduct, stockWarehouse, ordersVisit]) {
      if (!indexes.contains(index.entityName)) await m.createIndex(index);
    }
    await _addMissing(m, products, [products.weightKg, products.vatRate]);
    await _addMissing(m, outlets, [outlets.publicName]);
    for (final stream in ['products', 'outlets']) {
      await (delete(syncState)..where(
            (s) => s.key.isIn([
              SyncState.cursor(stream),
              SyncState.fullFetch(stream),
            ]),
          ))
          .go();
    }
  }

  /// Adds the [columns] [table] does not have yet; true if it added any.
  Future<bool> _addMissing(
    Migrator m,
    TableInfo table,
    List<GeneratedColumn> columns,
  ) async {
    final existing = {
      for (final row in await customSelect(
        "SELECT name FROM pragma_table_info('${table.actualTableName}')",
      ).get())
        row.read<String>('name'),
    };
    var added = false;
    for (final column in columns) {
      if (existing.contains(column.name)) continue;
      await m.addColumn(table, column);
      added = true;
    }
    return added;
  }

  /// The columns of a cancelled, corrected and timed visit (ADR-0047 p. 4). Each is added only if
  /// missing: the step does not depend on the order in which schema steps of parallel tasks land.
  Future<void> _addVisitClosing(Migrator m) async {
    final existing = {
      for (final row in await customSelect(
        "SELECT name FROM pragma_table_info('visits')",
      ).get())
        row.read<String>('name'),
    };
    for (final column in <GeneratedColumn>[
      visits.cancelledAt,
      visits.cancelReason,
      visits.cancelComment,
      visits.correctedAt,
      visits.durationMs,
      visits.clockAnchorMs,
    ]) {
      if (!existing.contains(column.name)) await m.addColumn(visits, column);
    }
    final photoColumns = {
      for (final row in await customSelect(
        "SELECT name FROM pragma_table_info('photos')",
      ).get())
        row.read<String>('name'),
    };
    if (!photoColumns.contains(photos.awaited.name)) {
      await m.addColumn(photos, photos.awaited);
      // Queued photos of accepted visits are the ones the server awaits.
      await customStatement(
        "UPDATE photos SET awaited = 1 WHERE status = 'pending' AND visit_id IN "
        "(SELECT id FROM visits WHERE status = 'accepted')",
      );
    }
  }

  /// Replaces the stored user and project after sign-in.
  ///
  /// When another user signs in, the downloaded data of the previous one goes (outlets, configs,
  /// cursors), and so do their visits that are no longer queued. Their unsent visits and photos stay
  /// until they sign in again and send them (ADR-0021 p. 8).
  Future<void> saveSession(UserRow user, ProjectRow project) async {
    final files = await transaction(() async {
      var files = <String>[];
      final previous = await select(users).getSingleOrNull();
      if (previous != null && previous.id != user.id) {
        await delete(outlets).go();
        await delete(products).go();
        await delete(productLists).go();
        await delete(outletAssortment).go();
        await delete(visitPlans).go();
        await delete(lastPrices).go();
        await delete(teamMembers).go();
        await deleteOrderData();
        // Their drafts are lost as on a sign-out (RFC-7 «Выход пользователя»); their queued orders
        // stay with the outbox until they sign in again and send them, as unsent visits do
        // (ADR-0021 p. 8, ADR-0139 p. 7).
        final lost = selectOnly(orderDrafts)
          ..addColumns([orderDrafts.outletId])
          ..where(
            orderDrafts.userId.equals(previous.id) &
                orderDrafts.status.equalsValue(OrderDraftStatus.queued).not(),
          );
        await (delete(orderDraftLines)..where(
              (l) => l.userId.equals(previous.id) & l.outletId.isInQuery(lost),
            ))
            .go();
        await (delete(orderDrafts)..where(
              (d) =>
                  d.userId.equals(previous.id) &
                  d.status.equalsValue(OrderDraftStatus.queued).not(),
            ))
            .go();
        files = await deleteTasks(const Constant(true));
        await delete(configVersions).go();
        await delete(syncState).go();
        // Drafts and sent visits go; unsent and rejected ones stay with their files, as do sent
        // visits with a photo still queued or rejected (ADR-0021 p. 6, 8).
        files += await deleteVisits(
          (v) =>
              v.userId.equals(previous.id) &
              v.status.isInValues([VisitStatus.draft, VisitStatus.accepted]) &
              v.id.isInQuery(visitsWithPhotosToKeep()).not(),
        );
      }
      await delete(users).go();
      await delete(projects).go();
      await into(users).insert(user);
      await into(projects).insert(project);
      return files;
    });
    deleteFiles(files);
  }

  /// Deletes what the order streams brought: the catalog, the outlet data and accepted orders.
  Future<void> deleteOrderData() async {
    for (final table in <TableInfo>[
      productGroups,
      priceLists,
      prices,
      warehouses,
      stock,
      outletOrderData,
      orders,
    ]) {
      await delete(table).go();
    }
  }

  /// Visits with a photo still to send or rejected: their files are the only copy. With
  /// [rejectedBefore], a photo rejected before it no longer keeps its visit (ADR-0046).
  JoinedSelectStatement<$PhotosTable, PhotoRow> visitsWithPhotosToKeep({
    DateTime? rejectedBefore,
  }) {
    final rejected = photos.status.equalsValue(PhotoStatus.rejected);
    return selectOnly(photos)
      ..addColumns([photos.visitId])
      ..where(
        photos.status.equalsValue(PhotoStatus.pending) |
            (rejectedBefore == null
                ? rejected
                : rejected &
                      (photos.rejectedAt.isNull() |
                          photos.rejectedAt.isBiggerOrEqualValue(
                            rejectedBefore,
                          ))),
      );
  }

  /// Deletes everything of every user, unsent visits included, and returns the photo files to
  /// delete: the server revoked this device or the upload window of a deactivated user is over
  /// (ADR-0038 p. 4, ADR-0046).
  Future<List<String>> wipe() => transaction(() async {
    final files = [
      ...await (selectOnly(photos)..addColumns([photos.filePath]))
          .map((r) => r.read(photos.filePath)!)
          .get(),
      ...await _examplePaths(const Constant(true)),
      ...await (selectOnly(taskUploads)
            ..addColumns([taskUploads.examplePath])
            ..where(taskUploads.examplePath.isNotNull()))
          .map((r) => r.read(taskUploads.examplePath)!)
          .get(),
    ];
    for (final table in allTables.toList().reversed) {
      await delete(table).go();
    }
    return files;
  });

  /// Deletes the visits matching [where] with their answers, photos and outbox entries; returns
  /// the paths of their photo files for [deleteFiles] after the transaction.
  Future<List<String>> deleteVisits(
    Expression<bool> Function($VisitsTable v) where,
  ) async {
    final ids =
        await (selectOnly(visits)
              ..addColumns([visits.id])
              ..where(where(visits)))
            .map((r) => r.read(visits.id)!)
            .get();
    if (ids.isEmpty) return const [];
    final files =
        await (selectOnly(photos)
              ..addColumns([photos.filePath])
              ..where(photos.visitId.isIn(ids)))
            .map((r) => r.read(photos.filePath)!)
            .get();
    final photoIds =
        await (selectOnly(photos)
              ..addColumns([photos.id])
              ..where(photos.visitId.isIn(ids)))
            .map((r) => r.read(photos.id)!)
            .get();
    await (delete(outbox)..where(
          (o) =>
              (o.kind.equalsValue(OutboxKind.visit) & o.entityId.isIn(ids)) |
              (o.kind.equalsValue(OutboxKind.photo) &
                  o.entityId.isIn(photoIds)),
        ))
        .go();
    // Answers, photos and the SKU snapshot go with the visit (ON DELETE CASCADE).
    await (delete(visits)..where((v) => v.id.isIn(ids))).go();
    return files;
  }

  /// Deletes the tasks matching [where]; returns the paths of their downloaded example photos for
  /// [deleteFiles] after the transaction.
  Future<List<String>> deleteTasks(Expression<bool> where) async {
    final files = await _examplePaths(where);
    await (delete(visitTasks)..where((_) => where)).go();
    return files;
  }

  Future<List<String>> _examplePaths(Expression<bool> where) =>
      (selectOnly(visitTasks)
            ..addColumns([visitTasks.examplePath])
            ..where(where & visitTasks.examplePath.isNotNull()))
          .map((r) => r.read(visitTasks.examplePath)!)
          .get();

  /// The stored user and project, or null if there are none.
  Future<(UserRow, ProjectRow)?> loadSession() async {
    final user = await select(users).getSingleOrNull();
    final project = await select(projects).getSingleOrNull();
    if (user == null || project == null) return null;
    return (user, project);
  }
}

/// Deletes photo files that may already be gone.
void deleteFiles(Iterable<String> paths) {
  for (final path in paths) {
    final file = File(path);
    if (file.existsSync()) file.deleteSync();
  }
}
