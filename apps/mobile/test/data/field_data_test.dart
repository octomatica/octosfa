import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/visits.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';

void main() {
  late Directory dir;
  late AppDatabase db;
  late VisitStore store;
  late FieldData data;
  final today = DateTime(2026, 10, 18);

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_field_data_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c6' * 32);
    await seedField(db);
    store = VisitStore(db);
    data = FieldData(db);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> visit(
    String id,
    DateTime startedAt, {
    String user = userId,
    bool finish = false,
  }) async {
    await store.createDraft(
      id: id,
      userId: user,
      projectId: projectId,
      outletId: outletA,
      configVersion: 1,
      templateKey: 'slice1_visit',
      startedAt: startedAt,
    );
    if (finish) {
      await store.complete(
        id,
        finishedAt: startedAt.add(const Duration(minutes: 20)),
      );
    }
  }

  test('«My day»: the draft first, then today\'s visits newest first; not yesterday\'s, '
      'not another user\'s', () async {
    await visit(
      'yesterday',
      today.subtract(const Duration(hours: 2)),
      finish: true,
    );
    await visit('morning', today.add(const Duration(hours: 8)), finish: true);
    await visit('noon', today.add(const Duration(hours: 12)), finish: true);
    await visit(
      'other',
      today.add(const Duration(hours: 9)),
      user: 'someone',
      finish: true,
    );
    // A draft from yesterday is still in progress: it stays on top.
    await visit('draft', today.subtract(const Duration(hours: 1)));

    final day = await data.watchDay(userId, today).first;

    expect(day.map((v) => v.visit.id), ['draft', 'noon', 'morning']);
    expect(day.first.outlet?.name, 'Corner Shop');
    expect(await data.draftOf(userId).then((v) => v?.id), 'draft');
    expect(await data.draftOf('someone'), isNull);
  });

  test('«Upload» lists what the server has not accepted', () async {
    await visit('waiting', today.add(const Duration(hours: 8)), finish: true);
    await visit('draft', today.add(const Duration(hours: 9)));
    await store.attachPhoto(
      id: 'p-draft',
      visitId: 'draft',
      questionKey: 'shelf_photo_before',
      filePath: '${dir.path}/p.jpg',
      takenAt: today,
    );

    final unsent = await data.watchUnsent(userId).first;
    expect(unsent.map((v) => v.visit.id), ['waiting']);
    // Photos of a draft are not waiting for upload yet.
    expect(await data.watchUnsentPhotos(userId).first, isEmpty);
  });

  test(
    'the current config is the stored version the sync made current',
    () async {
      final current = await data.currentConfig(projectId);
      expect(current!.version, 1);
      expect(current.config.templates.map((t) => t.key), [
        'slice1_visit',
        'photo_check',
      ]);
      expect(await data.config(projectId, 2), isNull);
      expect(await data.currentConfig('other-project'), isNull);
    },
  );

  test('outlets: only active ones, by name', () async {
    await (db.update(db.outlets)..where((o) => o.id.equals(outletB))).write(
      const OutletsCompanion(active: Value(false)),
    );

    final outlets = await data.watchOutlets().first;
    expect(outlets.map((o) => o.name), ['Corner Shop']);
  });
}
