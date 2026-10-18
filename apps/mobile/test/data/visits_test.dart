import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';

void main() {
  late Directory dir;
  late AppDatabase db;
  late VisitStore store;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_visits_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c3' * 32);
    store = VisitStore(db, clock: () => DateTime.utc(2026, 10, 16, 9));
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> draft(String id) => store.createDraft(
    id: id,
    userId: 'u1',
    projectId: 'p1',
    outletId: 'o1',
    configVersion: 1,
    templateKey: 't',
    startedAt: DateTime.utc(2026, 10, 16, 8),
  );

  test('a draft is saved answer by answer; the last answer wins', () async {
    await draft('v1');
    await store.saveAnswer('v1', 'q', false);
    await store.saveAnswer('v1', 'q', true);

    final answers = await db.select(db.answers).get();
    expect(answers.single.questionKey, 'q');
    expect(jsonDecode(answers.single.value), true);
    expect(await db.select(db.outbox).get(), isEmpty);
  });

  test(
    'completing queues the visit and each photo in one transaction',
    () async {
      await draft('v1');
      for (final id in ['p1', 'p2']) {
        await store.addPhoto(
          id: id,
          visitId: 'v1',
          questionKey: 'shelf',
          filePath: '${dir.path}/$id.jpg',
          takenAt: DateTime.utc(2026, 10, 16, 8, 30),
          source: 'camera',
          location: const GeoPoint(52, 21, 5),
        );
      }

      await store.complete(
        'v1',
        finishedAt: DateTime.utc(2026, 10, 16, 8, 45),
        finish: const GeoPoint(52, 21),
      );

      final visit = await db.select(db.visits).getSingle();
      expect(visit.status, VisitStatus.completed);
      expect(visit.finishedAt!.toUtc(), DateTime.utc(2026, 10, 16, 8, 45));
      expect(visit.finishLatitude, 52);
      final entries = await db.select(db.outbox).get();
      expect(
        [for (final e in entries) '${e.kind.name}:${e.entityId}'],
        ['visit:v1', 'photo:p1', 'photo:p2'],
      );
      expect(entries.first.createdAt.toUtc(), DateTime.utc(2026, 10, 16, 9));
    },
  );

  test('a finished visit is not changed again', () async {
    await draft('v1');
    await store.complete('v1', finishedAt: DateTime.utc(2026, 10, 16, 8, 45));

    await expectLater(store.saveAnswer('v1', 'q', 1), throwsStateError);
    await expectLater(
      store.complete('v1', finishedAt: DateTime.utc(2026, 10, 16, 9)),
      throwsStateError,
    );
    await expectLater(store.saveAnswer('nope', 'q', 1), throwsStateError);
    expect(await db.select(db.outbox).get(), hasLength(1));
  });
}
