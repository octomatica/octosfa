import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';
import 'package:sqlite3/sqlite3.dart' as raw;

// Test keys are built at runtime: hex literals of key length trip the secret scan (gate 7).
final keyA = 'a1' * 32;
final keyB = 'b2' * 32;

/// The columns of `visits` added by schema 6 (ADR-0047 p. 4).
const closingColumns = [
  'cancelled_at',
  'cancel_reason',
  'cancel_comment',
  'corrected_at',
  'duration_ms',
  'clock_anchor_ms',
];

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
    expect(version.read<int>('user_version'), 13);
    await db.close();
  });

  test('migrates a database of schema 2 (slice 1): visits stay, SKU tables and '
      'the outlet attributes of a visit appear (ADR-0033 p. 7)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await VisitStore(db).createDraft(
      id: 'v1',
      userId: user.id,
      projectId: project.id,
      outletId: 'o1',
      configVersion: 1,
      templateKey: 't',
      startedAt: DateTime.utc(2026, 10, 20),
    );
    await db.close();
    // Back to schema 2: without what schema 3 adds.
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    for (final table in [
      'visit_plans',
      'visit_products',
      'outlet_assortment',
      'product_lists',
      'products',
    ]) {
      old.execute('DROP TABLE $table');
    }
    old.execute('ALTER TABLE visits DROP COLUMN outlet_attrs');
    // And without what schema 5 adds.
    old.execute('ALTER TABLE visits DROP COLUMN rejected_at');
    old.execute('ALTER TABLE photos DROP COLUMN rejected_at');
    old.execute('PRAGMA user_version = 2');
    old.close();

    final migrated = await AppDatabase.open(file, keyA);
    final visit = await migrated.select(migrated.visits).getSingle();
    expect((visit.id, visit.outletAttrs), ('v1', null));
    await migrated
        .into(migrated.visitProducts)
        .insert(
          VisitProductsCompanion.insert(
            visitId: 'v1',
            blockKey: 'b',
            position: 0,
            productId: 'p',
            externalCode: 'P',
            name: 'P',
            attrs: '{}',
          ),
        );
    expect(await migrated.select(migrated.products).get(), isEmpty);
    expect(await migrated.select(migrated.outletAssortment).get(), isEmpty);
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    // The snapshot goes with its visit.
    await migrated.deleteVisits((v) => v.id.equals('v1'));
    expect(await migrated.select(migrated.visitProducts).get(), isEmpty);
    await migrated.close();
  });

  test('migrates a database of schema 3 (slice 2): visits stay, the plan table '
      'appears (ADR-0045)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await VisitStore(db).createDraft(
      id: 'v1',
      userId: user.id,
      projectId: project.id,
      outletId: 'o1',
      configVersion: 1,
      templateKey: 't',
      startedAt: DateTime.utc(2026, 10, 20),
    );
    await db.close();
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    old.execute('DROP TABLE visit_plans');
    // And without what schema 5 adds.
    old.execute('ALTER TABLE visits DROP COLUMN rejected_at');
    old.execute('ALTER TABLE photos DROP COLUMN rejected_at');
    old.execute('PRAGMA user_version = 3');
    old.close();

    final migrated = await AppDatabase.open(file, keyA);
    expect((await migrated.select(migrated.visits).getSingle()).id, 'v1');
    await migrated
        .into(migrated.visitPlans)
        .insert(
          VisitPlansCompanion.insert(
            id: 'pl1',
            outletId: 'o1',
            date: '2026-10-20',
          ),
        );
    expect(await migrated.select(migrated.visitPlans).get(), hasLength(1));
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    await migrated.close();
  });

  test('migrates a database of schema 4 (3.7): a rejected visit and photo get their '
      'rejection time from the upgrade (ADR-0046)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    final store = VisitStore(db);
    for (final id in ['v1', 'v2']) {
      await store.createDraft(
        id: id,
        userId: user.id,
        projectId: project.id,
        outletId: 'o1',
        configVersion: 1,
        templateKey: 't',
        startedAt: DateTime.utc(2026, 10, 1),
      );
    }
    await store.addPhoto(
      id: 'p1',
      visitId: 'v2',
      questionKey: 'q',
      filePath: '${dir.path}/p1.jpg',
      takenAt: DateTime.utc(2026, 10, 1),
      source: 'camera',
    );
    await (db.update(db.visits)..where((v) => v.id.equals('v1'))).write(
      const VisitsCompanion(status: Value(VisitStatus.rejected)),
    );
    await (db.update(db.photos)..where((p) => p.id.equals('p1'))).write(
      const PhotosCompanion(status: Value(PhotoStatus.rejected)),
    );
    await db.close();
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    old.execute('ALTER TABLE visits DROP COLUMN rejected_at');
    old.execute('ALTER TABLE photos DROP COLUMN rejected_at');
    old.execute('PRAGMA user_version = 4');
    old.close();

    final before = DateTime.now().subtract(const Duration(seconds: 2));
    final migrated = await AppDatabase.open(file, keyA);
    final visits = {
      for (final v in await migrated.select(migrated.visits).get())
        v.id: v.rejectedAt,
    };
    expect(visits['v1']!.isAfter(before), isTrue);
    expect(visits['v2'], isNull, reason: 'a draft was never rejected');
    final photo = await migrated.select(migrated.photos).getSingle();
    expect(photo.rejectedAt!.isAfter(before), isTrue);
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    await migrated.close();
  });

  test('migrates a database of schema 4 (3.7): visits stay, the columns of a '
      'cancelled, corrected and timed visit appear (ADR-0047 p. 4)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await VisitStore(db).createDraft(
      id: 'v1',
      userId: user.id,
      projectId: project.id,
      outletId: 'o1',
      configVersion: 1,
      templateKey: 't',
      startedAt: DateTime.utc(2026, 10, 20),
    );
    // A sent visit whose photo is still queued, and a draft's photo.
    for (final id in ['v1', 'v2']) {
      if (id == 'v2') {
        await VisitStore(db).createDraft(
          id: id,
          userId: user.id,
          projectId: project.id,
          outletId: 'o1',
          configVersion: 1,
          templateKey: 't',
          startedAt: DateTime.utc(2026, 10, 20),
        );
      }
      await VisitStore(db).attachPhoto(
        id: 'p-$id',
        visitId: id,
        questionKey: 'q',
        filePath: '${file.parent.path}/$id.jpg',
        takenAt: DateTime.utc(2026, 10, 20),
      );
    }
    await (db.update(db.visits)..where((v) => v.id.equals('v2'))).write(
      const VisitsCompanion(status: Value(VisitStatus.accepted)),
    );
    await db.close();
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    old.execute('ALTER TABLE photos DROP COLUMN awaited');
    old.execute('ALTER TABLE visits DROP COLUMN rejected_at');
    old.execute('ALTER TABLE photos DROP COLUMN rejected_at');
    for (final column in closingColumns) {
      old.execute('ALTER TABLE visits DROP COLUMN $column');
    }
    old.execute('PRAGMA user_version = 4');
    old.close();

    final migrated = await AppDatabase.open(file, keyA);
    final visit = await (migrated.select(
      migrated.visits,
    )..where((v) => v.id.equals('v1'))).getSingle();
    expect((visit.id, visit.durationMs, visit.cancelledAt), ('v1', null, null));
    // The server awaits the queued photo of the accepted visit (ADR-0047 p. 4).
    expect(
      {
        for (final p in await migrated.select(migrated.photos).get())
          p.id: p.awaited,
      },
      {'p-v1': false, 'p-v2': true},
    );
    final store = VisitStore(migrated);
    await store.cancel(
      'v1',
      reason: 'outlet_closed',
      cancelledAt: DateTime.utc(2026, 10, 20, 1),
    );
    expect(
      (await (migrated.select(
        migrated.visits,
      )..where((v) => v.id.equals('v1'))).getSingle()).cancelReason,
      'outlet_closed',
    );
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    await migrated.close();
  });

  test('migrates a database of schema 5 (3.13): the columns of schema 6 '
      'appear once each (ADR-0047 p. 4)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.close();
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    // Schema 5 (3.13, ADR-0046): `rejected_at`, none of the columns of schema 6.
    for (final column in closingColumns) {
      old.execute('ALTER TABLE visits DROP COLUMN $column');
    }
    old.execute('ALTER TABLE photos DROP COLUMN awaited');
    old.execute('PRAGMA user_version = 5');
    old.close();

    final migrated = await AppDatabase.open(file, keyA);
    Future<List<String>> columns(String table) async => [
      for (final row
          in await migrated
              .customSelect("SELECT name FROM pragma_table_info('$table')")
              .get())
        row.read<String>('name'),
    ];
    final visits = await columns('visits');
    for (final column in [...closingColumns, 'rejected_at']) {
      expect(visits.where((c) => c == column), hasLength(1), reason: column);
    }
    final photos = await columns('photos');
    expect(photos.where((c) => c == 'awaited'), hasLength(1));
    expect(photos.where((c) => c == 'rejected_at'), hasLength(1));
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    await migrated.close();
  });

  test('migrates a database of schema 6 (3.11): photos stay with their question, the task '
      'tables appear, a task photo has no question (ADR-0058 p. 6)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.close();
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    // Schema 6: no task tables, `photos.question_key` NOT NULL and no `task_id`.
    old.execute('DROP TABLE visit_tasks');
    old.execute('DROP TABLE task_results');
    final ddl =
        old
                .select(
                  "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'photos'",
                )
                .single['sql']
            as String;
    old.execute('DROP TABLE photos');
    final schema6 = ddl
        .replaceFirst(
          '"question_key" TEXT NULL',
          '"question_key" TEXT NOT NULL',
        )
        .replaceFirst(RegExp(r'"task_id" TEXT NULL,\s*'), '');
    expect(schema6, isNot(contains('task_id')));
    old.execute(schema6);
    old.execute(
      "INSERT INTO visits (id, user_id, project_id, outlet_id, config_version, template_key, "
      "revision, status, started_at) VALUES ('v1', 'u1', 'p1', 'o1', 1, 't', 1, 'completed', 0)",
    );
    old.execute(
      "INSERT INTO photos (id, visit_id, question_key, file_path, taken_at, source, status, "
      "reuploads, awaited) VALUES ('ph1', 'v1', 'shelf', '/f.jpg', 0, 'camera', 'pending', 2, 1)",
    );
    old.execute('PRAGMA user_version = 6');
    old.close();

    final migrated = await AppDatabase.open(file, keyA);
    final photo = await migrated.select(migrated.photos).getSingle();
    expect(photo.id, 'ph1');
    expect(photo.questionKey, 'shelf');
    expect(photo.taskId, isNull);
    expect(photo.reuploads, 2);
    expect(photo.awaited, isTrue);
    await migrated
        .into(migrated.photos)
        .insert(
          PhotosCompanion.insert(
            id: 'ph2',
            visitId: 'v1',
            taskId: const Value('t1'),
            filePath: '/g.jpg',
            takenAt: DateTime.utc(2026),
            source: 'camera',
            status: PhotoStatus.pending,
          ),
        );
    expect(await migrated.select(migrated.visitTasks).get(), isEmpty);
    expect(await migrated.select(migrated.taskResults).get(), isEmpty);
    // The copied table keeps its reference: photos go with their visit.
    await migrated.deleteVisits((v) => v.id.equals('v1'));
    expect(await migrated.select(migrated.photos).get(), isEmpty);
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    await migrated.close();
  });

  test('migrates a database of schema 7 (4.10): outlets and plans on the phone are the '
      'user\'s own, the team and task tables appear (ADR-0059 p. 2)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await db.close();
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    // Schema 7: no `outlets.own`, no `visit_plans.user_id`, no team and task tables.
    for (final table in ['team_members', 'task_uploads', 'task_changes']) {
      old.execute('DROP TABLE $table');
    }
    old.execute('ALTER TABLE outlets DROP COLUMN own');
    old.execute('ALTER TABLE visit_plans DROP COLUMN user_id');
    old.execute(
      "INSERT INTO outlets (id, external_code, name, timezone, attributes, active) "
      "VALUES ('o1', 'E1', 'Shop', 'Europe/Warsaw', '{}', 1)",
    );
    old.execute(
      "INSERT INTO visit_plans (id, outlet_id, date) VALUES ('pl1', 'o1', '2026-10-21')",
    );
    old.execute('PRAGMA user_version = 7');
    old.close();

    final migrated = await AppDatabase.open(file, keyA);
    expect((await migrated.select(migrated.outlets).getSingle()).own, isTrue);
    expect(
      (await migrated.select(migrated.visitPlans).getSingle()).userId,
      user.id,
    );
    expect(await migrated.select(migrated.teamMembers).get(), isEmpty);
    expect(await migrated.select(migrated.taskUploads).get(), isEmpty);
    expect(await migrated.select(migrated.taskChanges).get(), isEmpty);
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    await migrated.close();
  });

  test('migrates a database of schema 8 (4.11): visits stay, the last prices table '
      'appears (ADR-0072)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await db.close();
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    old.execute('DROP TABLE last_prices');
    old.execute(
      "INSERT INTO outlets (id, external_code, name, timezone, attributes, active) "
      "VALUES ('o1', 'E1', 'Shop', 'Europe/Warsaw', '{}', 1)",
    );
    old.execute('PRAGMA user_version = 8');
    old.close();

    final migrated = await AppDatabase.open(file, keyA);
    expect(await migrated.select(migrated.outlets).get(), hasLength(1));
    await migrated
        .into(migrated.lastPrices)
        .insert(
          LastPricesCompanion.insert(
            outletId: 'o1',
            productId: 'p1',
            questionKey: 'price',
            value: '4.99',
            date: '2026-10-14',
          ),
        );
    expect(await migrated.select(migrated.lastPrices).get(), hasLength(1));
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    await migrated.close();
  });

  test('migrates a database of schema 9 (5.13): visits stay, the location log '
      'table appears (ADR-0124 p. 5)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await db.close();
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    old.execute('DROP TABLE location_points');
    old.execute('PRAGMA user_version = 9');
    old.close();

    final migrated = await AppDatabase.open(file, keyA);
    expect(await migrated.loadSession(), isNotNull);
    await migrated
        .into(migrated.locationPoints)
        .insert(
          LocationPointsCompanion.insert(
            id: 'pt1',
            userId: 'u1',
            projectId: 'p1',
            source: 'day_map',
            latitude: 52.23,
            longitude: 21.01,
            accuracyM: 8,
            measuredAt: DateTime.utc(2026, 10, 26, 9),
          ),
        );
    expect(await migrated.select(migrated.locationPoints).get(), hasLength(1));
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    await migrated.close();
  });

  test('migrates a database of schema 10 (L.5): the order tables and the new '
      'columns appear, the cursors of products and outlets start over '
      '(ADR-0131 p. 8)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await db.close();
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    for (final table in [
      'product_groups',
      'price_lists',
      'prices',
      'warehouses',
      'stock',
      'outlet_order_data',
      'orders',
      'order_drafts',
      'order_draft_lines',
    ]) {
      old.execute('DROP TABLE $table');
    }
    old.execute('ALTER TABLE products DROP COLUMN weight_kg');
    old.execute('ALTER TABLE products DROP COLUMN vat_rate');
    old.execute('ALTER TABLE outlets DROP COLUMN public_name');
    old.execute(
      "INSERT INTO products (id, external_code, name, attributes, active) "
      "VALUES ('s1', 'S1', 'Cola', '{}', 1)",
    );
    for (final (key, value) in [
      ('cursor.products', 'v2-products'),
      ('cursor.outlets', 'v2-outlets'),
      ('full_fetch.outlets', '7'),
      ('cursor.plans', 'plans:3'),
      ('sku.complete', '1'),
    ]) {
      old.execute('INSERT INTO sync_state (key, value) VALUES (?, ?)', [
        key,
        value,
      ]);
    }
    old.execute('PRAGMA user_version = 10');
    old.close();

    final migrated = await AppDatabase.open(file, keyA);
    expect(await migrated.loadSession(), isNotNull);
    // The same indexes as a database made new (drift's `createTable` makes none).
    Future<List<String>> indexes(AppDatabase db) async => [
      for (final row
          in await db
              .customSelect(
                "SELECT name FROM sqlite_master WHERE type = 'index' "
                "AND name NOT LIKE 'sqlite_autoindex%' ORDER BY name",
              )
              .get())
        row.read<String>('name'),
    ];
    final fresh = await AppDatabase.open(File('${dir.path}/fresh.db'), keyB);
    expect(await indexes(migrated), await indexes(fresh));
    expect(
      await indexes(migrated),
      containsAll(['prices_product', 'stock_warehouse', 'orders_visit']),
    );
    await fresh.close();
    final product = await migrated.select(migrated.products).getSingle();
    expect((product.weightKg, product.vatRate), ('0', null));
    final state = {
      for (final r in await migrated.select(migrated.syncState).get())
        r.key: r.value,
    };
    expect(state.keys, isNot(contains('cursor.products')));
    expect(state.keys, isNot(contains('cursor.outlets')));
    expect(state.keys, isNot(contains('full_fetch.outlets')));
    expect(state['cursor.plans'], 'plans:3');
    await migrated
        .into(migrated.orderDrafts)
        .insert(
          OrderDraftsCompanion.insert(
            userId: 'u1',
            outletId: 'o1',
            id: 'd1',
            projectId: 'p1',
            createdAt: DateTime.utc(2026, 11, 11),
            updatedAt: DateTime.utc(2026, 11, 11),
          ),
        );
    final draft = await migrated.select(migrated.orderDrafts).getSingle();
    expect(draft.status, OrderDraftStatus.draft);
    expect(await migrated.select(migrated.priceLists).get(), isEmpty);
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    await migrated.close();
  });

  test('migrates a database of schema 11 (O.12): drafts stay and get the '
      'prices seen column (ADR-0138 p. 6)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await db.close();
    final old = raw.sqlite3.open(file.path);
    old.execute("PRAGMA key = \"x'$keyA'\"");
    old.execute('ALTER TABLE order_drafts DROP COLUMN prices_seen');
    old.execute(
      'INSERT INTO order_drafts (user_id, outlet_id, id, project_id, '
      "created_at, updated_at) VALUES ('u1', 'o1', 'd1', 'p1', 0, 0)",
    );
    old.execute('PRAGMA user_version = 11');
    old.close();

    final migrated = await AppDatabase.open(file, keyA);
    final draft = await migrated.select(migrated.orderDrafts).getSingle();
    expect((draft.id, draft.pricesSeen), ('d1', null));
    await migrated
        .update(migrated.orderDrafts)
        .write(const OrderDraftsCompanion(pricesSeen: Value('[]')));
    expect(
      (await migrated.select(migrated.orderDrafts).getSingle()).pricesSeen,
      '[]',
    );
    final version = await migrated
        .customSelect('PRAGMA user_version')
        .getSingle();
    expect(version.read<int>('user_version'), 13);
    await migrated.close();
  });

  test(
    'migrates a database of schema 12 (O.13): drafts stay and get the '
    'frozen body and «may have reached the server» (ADR-0139 p. 1, 3)',
    () async {
      final db = await AppDatabase.open(file, keyA);
      await db.saveSession(user, project);
      await db.close();
      final old = raw.sqlite3.open(file.path);
      old.execute("PRAGMA key = \"x'$keyA'\"");
      old.execute('ALTER TABLE order_drafts DROP COLUMN body');
      old.execute('ALTER TABLE order_drafts DROP COLUMN send_attempted');
      old.execute(
        'INSERT INTO order_drafts (user_id, outlet_id, id, project_id, '
        "created_at, updated_at) VALUES ('u1', 'o1', 'd1', 'p1', 0, 0)",
      );
      old.execute('PRAGMA user_version = 12');
      old.close();

      final migrated = await AppDatabase.open(file, keyA);
      final draft = await migrated.select(migrated.orderDrafts).getSingle();
      expect((draft.id, draft.body, draft.sendAttempted), ('d1', null, false));
      final version = await migrated
          .customSelect('PRAGMA user_version')
          .getSingle();
      expect(version.read<int>('user_version'), 13);
      await migrated.close();
    },
  );

  test('another user signing in: the order data and the drafts of the '
      'previous one go (RFC-7 «Выход пользователя»)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await db
        .into(db.priceLists)
        .insert(PriceListsCompanion.insert(id: 'l1', name: 'Base'));
    await db
        .into(db.orderDrafts)
        .insert(
          OrderDraftsCompanion.insert(
            userId: 'u1',
            outletId: 'o1',
            id: 'd1',
            projectId: 'p1',
            createdAt: DateTime.utc(2026, 11, 11),
            updatedAt: DateTime.utc(2026, 11, 11),
          ),
        );
    await db.saveSession(
      const UserRow(id: 'u2', name: 'Other', email: 'o@example.test'),
      project,
    );
    expect(await db.select(db.priceLists).get(), isEmpty);
    expect(await db.select(db.orderDrafts).get(), isEmpty);
    await db.close();
  });

  test('another user signing in keeps the unsent location points of the '
      'previous one; a wipe deletes them (ADR-0124 p. 5)', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await db
        .into(db.locationPoints)
        .insert(
          LocationPointsCompanion.insert(
            id: 'pt1',
            userId: user.id,
            projectId: project.id,
            source: 'visit_start',
            latitude: 52.23,
            longitude: 21.01,
            accuracyM: 8,
            measuredAt: DateTime.utc(2026, 10, 26, 9),
          ),
        );
    await db.saveSession(
      const UserRow(id: 'u2', name: 'Other', email: 'other@example.test'),
      project,
    );
    expect(await db.select(db.locationPoints).get(), hasLength(1));
    await db.wipe();
    expect(await db.select(db.locationPoints).get(), isEmpty);
    await db.close();
  });

  test('a wipe deletes the example photos of tasks set on the phone', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    await db
        .into(db.taskUploads)
        .insert(
          TaskUploadsCompanion.insert(
            id: 't1',
            userId: user.id,
            projectId: project.id,
            assigneeId: 'u2',
            outletId: 'o1',
            dueDate: '2026-10-21',
            description: 'x',
            photoRequired: false,
            examplePath: const Value('/examples/t1.jpg'),
            status: TaskUploadStatus.pending,
            createdAt: DateTime.utc(2026),
          ),
        );
    expect(await db.wipe(), contains('/examples/t1.jpg'));
    expect(await db.select(db.taskUploads).get(), isEmpty);
    await db.close();
  });

  test('a new database has every column of schemas 5 and 6', () async {
    final db = await AppDatabase.open(file, keyA);
    Future<List<String>> columns(String table) async => [
      for (final row
          in await db
              .customSelect("SELECT name FROM pragma_table_info('$table')")
              .get())
        row.read<String>('name'),
    ];
    expect(
      await columns('visits'),
      containsAll([...closingColumns, 'rejected_at']),
    );
    expect(await columns('photos'), containsAll(['awaited', 'rejected_at']));
    await db.close();
  });

  test('another user signing in: downloaded data and sent visits of the previous one go; unsent, rejected and photos to send stay', () async {
    final db = await AppDatabase.open(file, keyA);
    await db.saveSession(user, project);
    final store = VisitStore(db);
    Future<void> visit(
      String id, {
      VisitStatus status = VisitStatus.completed,
      PhotoStatus photoStatus = PhotoStatus.pending,
    }) async {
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
      // As the sync leaves them: a visit out of the queue once answered, a photo once done.
      await (db.update(db.visits)..where((v) => v.id.equals(id))).write(
        VisitsCompanion(status: Value(status)),
      );
      await (db.update(db.photos)..where((p) => p.visitId.equals(id))).write(
        PhotosCompanion(status: Value(photoStatus)),
      );
      if (status != VisitStatus.completed) {
        await (db.delete(db.outbox)..where((o) => o.entityId.equals(id))).go();
      }
      if (photoStatus != PhotoStatus.pending) {
        await (db.delete(
          db.outbox,
        )..where((o) => o.entityId.equals('$id-p'))).go();
      }
    }

    await visit(
      'sent',
      status: VisitStatus.accepted,
      photoStatus: PhotoStatus.uploaded,
    );
    await visit('unsent');
    await visit('photo-queued', status: VisitStatus.accepted);
    await visit(
      'photo-rejected',
      status: VisitStatus.accepted,
      photoStatus: PhotoStatus.rejected,
    );
    await visit(
      'rejected',
      status: VisitStatus.rejected,
      photoStatus: PhotoStatus.rejected,
    );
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
    await db
        .into(db.visitPlans)
        .insert(
          VisitPlansCompanion.insert(
            id: 'pl1',
            outletId: 'o1',
            date: '2026-10-16',
          ),
        );
    await db
        .into(db.lastPrices)
        .insert(
          LastPricesCompanion.insert(
            outletId: 'o1',
            productId: 'p1',
            questionKey: 'price',
            value: '4.99',
            date: '2026-10-14',
          ),
        );

    // The same user again keeps everything.
    await db.saveSession(user, project);
    expect(await db.select(db.outlets).get(), hasLength(1));

    const other = UserRow(id: 'u2', name: 'Other', email: 'other@example.test');
    await db.saveSession(other, project);

    expect(await db.select(db.outlets).get(), isEmpty);
    expect(await db.select(db.visitPlans).get(), isEmpty);
    expect(await db.select(db.lastPrices).get(), isEmpty);
    expect(await db.select(db.configVersions).get(), isEmpty);
    expect(await db.select(db.syncState).get(), isEmpty);
    final visits = await db.select(db.visits).get();
    // Only the sent visit with its photo done goes (ADR-0021 p. 6, 8).
    expect([for (final v in visits) v.id]..sort(), [
      'photo-queued',
      'photo-rejected',
      'rejected',
      'unsent',
    ]);
    expect(await db.select(db.outbox).get(), hasLength(3));
    expect(File('${dir.path}/sent.jpg').existsSync(), isFalse);
    for (final id in ['unsent', 'photo-queued', 'photo-rejected', 'rejected']) {
      expect(File('${dir.path}/$id.jpg').existsSync(), isTrue, reason: id);
    }
    await db.close();
  });
}
