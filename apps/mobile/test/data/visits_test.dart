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

  Future<Map<String, Object?>> answers() async => {
    for (final a in await db.select(db.answers).get())
      a.questionKey: jsonDecode(a.value),
  };

  Future<void> attach(String id) => store.attachPhoto(
    id: id,
    visitId: 'v1',
    questionKey: 'shelf',
    filePath: '${dir.path}/$id.jpg',
    takenAt: DateTime.utc(2026, 10, 16, 8, 30),
  );

  test(
    'a photo goes into its answer with its row; removing it takes both out',
    () async {
      await draft('v1');
      await attach('p1');
      await attach('p2');

      expect(await answers(), {
        'shelf': ['p1', 'p2'],
      });
      final photos = await db.select(db.photos).get();
      expect(photos.map((p) => (p.id, p.source)), [
        ('p1', 'camera'),
        ('p2', 'camera'),
      ]);

      expect(await store.detachPhoto('v1', 'p1'), '${dir.path}/p1.jpg');
      expect(await answers(), {
        'shelf': ['p2'],
      });
      // The last photo out: no answer is left, not an empty list.
      await store.detachPhoto('v1', 'p2');
      expect(await answers(), isEmpty);
      expect(await db.select(db.photos).get(), isEmpty);
      expect(await store.detachPhoto('v1', 'p2'), isNull);
    },
  );

  test('a photo of a finished visit cannot be removed', () async {
    await draft('v1');
    await attach('p1');
    await store.complete('v1', finishedAt: DateTime.utc(2026, 10, 16, 8, 45));

    await expectLater(store.detachPhoto('v1', 'p1'), throwsStateError);
    await expectLater(attach('p2'), throwsStateError);
    expect(await db.select(db.photos).get(), hasLength(1));
  });

  group('per_product answers (task 2.13)', () {
    Future<Map<String, Object?>> byProduct() async => {
      for (final a in await db.select(db.answers).get())
        '${a.questionKey}@${a.product}': jsonDecode(a.value),
    };

    test(
      'an answer per SKU; the same question of another SKU or of no SKU stays',
      () async {
        await draft('v1');
        await store.saveAnswer('v1', 'on_shelf', true, product: 's1');
        await store.saveAnswer('v1', 'on_shelf', false, product: 's2');
        await store.saveAnswer('v1', 'on_shelf', true);
        await store.saveAnswer('v1', 'on_shelf', false, product: 's1');
        await store.saveAnswer('v1', 'on_shelf', null, product: 's2');

        expect(await byProduct(), {
          'on_shelf@s1': false,
          'on_shelf@null': true,
        });
      },
    );

    test('«Mark the rest» answers only SKU without an answer; undo removes only unchanged ones', () async {
      await draft('v1');
      await store.saveAnswer('v1', 'on_shelf', false, product: 's1');

      final added = await store.answerUnanswered('v1', 'on_shelf', [
        's1',
        's2',
        's3',
        's3',
      ], true);
      expect(added, ['s2', 's3']);
      expect(await byProduct(), {
        'on_shelf@s1': false,
        'on_shelf@s2': true,
        'on_shelf@s3': true,
      });

      // The worker changed s3 since: undo keeps it.
      await store.saveAnswer('v1', 'on_shelf', false, product: 's3');
      await store.removeUnchanged('v1', 'on_shelf', added, true);
      expect(await byProduct(), {'on_shelf@s1': false, 'on_shelf@s3': false});
    });

    test('«Mark the rest» needs a draft', () async {
      await expectLater(
        store.answerUnanswered('nope', 'q', ['s1'], true),
        throwsStateError,
      );
      await expectLater(
        store.removeUnchanged('nope', 'q', ['s1'], true),
        throwsStateError,
      );
    });

    Future<void> attachTo(String id, String product) => store.attachPhoto(
      id: id,
      visitId: 'v1',
      questionKey: 'shelf',
      filePath: '${dir.path}/$id.jpg',
      takenAt: DateTime.utc(2026, 10, 16, 8, 30),
      product: product,
    );

    test(
      'a photo goes into the answer of its SKU and leaves it alone',
      () async {
        await draft('v1');
        await attachTo('p1', 's1');
        await attachTo('p2', 's2');
        await attachTo('p3', 's1');
        expect(await byProduct(), {
          'shelf@s1': ['p1', 'p3'],
          'shelf@s2': ['p2'],
        });

        await store.detachPhoto('v1', 'p1');
        await store.detachPhoto('v1', 'p2');
        expect(await byProduct(), {
          'shelf@s1': ['p3'],
        });
      },
    );

    test(
      'finishing drops a question hidden for one SKU with its photos only',
      () async {
        await draft('v1');
        await attachTo('p1', 's1');
        await attachTo('p2', 's2');
        await store.saveAnswer('v1', 'note', 'x');

        final dropped = await store.complete(
          'v1',
          finishedAt: DateTime.utc(2026, 10, 16, 9),
          hidden: {(key: 'shelf', product: 's1'), (key: 'note', product: null)},
        );

        expect(dropped, ['${dir.path}/p1.jpg']);
        expect(await byProduct(), {
          'shelf@s2': ['p2'],
        });
        expect((await db.select(db.photos).get()).map((p) => p.id), ['p2']);
        final outbox = await db.select(db.outbox).get();
        expect(outbox.map((e) => e.entityId), ['v1', 'p2']);
      },
    );
  });
}
