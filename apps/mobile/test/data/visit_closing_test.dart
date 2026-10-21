import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/device/monotonic_clock.dart';

import '../helpers/fake_monotonic.dart';

// Task 3.11, ADR-0047: cancel, correction and duration of a visit in the local database.

void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeMonotonic monotonic;
  late VisitStore store;
  final now = DateTime.utc(2026, 10, 16, 9);

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_visit_closing_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c7' * 32);
    monotonic = FakeMonotonic();
    store = VisitStore(db, clock: () => now, monotonic: monotonic);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> draft(String id, {VisitStore? using}) =>
      (using ?? store).createDraft(
        id: id,
        userId: 'u1',
        projectId: 'p1',
        outletId: 'o1',
        configVersion: 1,
        templateKey: 't',
        startedAt: DateTime.utc(2026, 10, 16, 8),
      );

  Future<String> photo(String visit, String id, {String question = 'q'}) async {
    final file = File('${dir.path}/$id.jpg')..writeAsBytesSync([1, 2, 3]);
    await store.attachPhoto(
      id: id,
      visitId: visit,
      questionKey: question,
      filePath: file.path,
      takenAt: DateTime.utc(2026, 10, 16, 8, 10),
    );
    return file.path;
  }

  Future<VisitRow> visit(String id) =>
      (db.select(db.visits)..where((v) => v.id.equals(id))).getSingle();

  Future<List<String>> outbox() async => [
    for (final e in await db.select(db.outbox).get())
      '${e.kind.name}:${e.entityId}',
  ];

  group('cancel (S3-4, В4)', () {
    test('answers, photos and the snapshot go; the visit keeps the reason and '
        'is queued alone', () async {
      await draft('v1');
      await store.saveAnswer('v1', 'ok', true);
      final files = [await photo('v1', 'p1'), await photo('v1', 'p2')];
      await db
          .into(db.visitProducts)
          .insert(
            VisitProductsCompanion.insert(
              visitId: 'v1',
              blockKey: 'b',
              position: 0,
              productId: 's1',
              externalCode: 'S1',
              name: 'Cola',
              attrs: '{}',
            ),
          );
      monotonic.advance(const Duration(minutes: 3));

      final dropped = await store.cancel(
        'v1',
        reason: 'outlet_closed',
        comment: '  Closed for inventory ',
        cancelledAt: DateTime.utc(2026, 10, 16, 8, 3),
      );

      expect(dropped, unorderedEquals(files));
      expect(await db.select(db.answers).get(), isEmpty);
      expect(await db.select(db.photos).get(), isEmpty);
      expect(await db.select(db.visitProducts).get(), isEmpty);
      final v = await visit('v1');
      expect(v.status, VisitStatus.completed);
      expect(v.cancelReason, 'outlet_closed');
      expect(v.cancelComment, 'Closed for inventory');
      expect(v.cancelledAt!.toUtc(), DateTime.utc(2026, 10, 16, 8, 3));
      expect(v.finishedAt!.toUtc(), DateTime.utc(2026, 10, 16, 8, 3));
      expect((v.durationMs, v.clockAnchorMs), (180000, null));
      expect(await outbox(), ['visit:v1']);
    });

    test('a blank comment is none', () async {
      await draft('v1');
      await store.cancel(
        'v1',
        reason: 'no_access',
        comment: '   ',
        cancelledAt: now,
      );
      expect((await visit('v1')).cancelComment, isNull);
    });

    test('a finished visit and a correction are not cancelled', () async {
      await draft('v1');
      await store.complete('v1', finishedAt: now);
      await expectLater(
        store.cancel('v1', reason: 'r', cancelledAt: now),
        throwsStateError,
      );
      await store.reopen('v1');
      await expectLater(
        store.cancel('v1', reason: 'r', cancelledAt: now),
        throwsStateError,
      );
      expect((await visit('v1')).cancelledAt, isNull);
    });
  });

  group('correction (S3-5, Г5)', () {
    test('«Edit» makes a draft of the next revision and takes it out of the '
        'outbox', () async {
      await draft('v1');
      await photo('v1', 'p1');
      await store.complete('v1', finishedAt: now);
      expect(await outbox(), ['visit:v1', 'photo:p1']);

      await store.reopen('v1');

      final v = await visit('v1');
      expect((v.status, v.revision), (VisitStatus.draft, 2));
      expect(await outbox(), isEmpty);
    });

    test(
      'finishing it again keeps the finish and the duration of the visit, '
      'records the correction time and queues only photos to upload',
      () async {
        await draft('v1');
        await photo('v1', 'p1');
        monotonic.advance(const Duration(minutes: 20));
        await store.complete(
          'v1',
          finishedAt: DateTime.utc(2026, 10, 16, 8, 20),
          finish: const GeoPoint(52, 21),
        );
        // The sync sent it: the photo is on the server.
        await (db.update(db.visits))
            .write(const VisitsCompanion(status: Value(VisitStatus.accepted)));
        await (db.update(db.photos))
            .write(const PhotosCompanion(status: Value(PhotoStatus.uploaded)));
        await db.delete(db.outbox).go();

        monotonic.advance(const Duration(hours: 2));
        await store.reopen('v1');
        await store.saveAnswer('v1', 'ok', false);
        await photo('v1', 'p2');
        await store.complete(
          'v1',
          finishedAt: DateTime.utc(2026, 10, 16, 10, 30),
          finish: const GeoPoint(1, 1),
        );

        final v = await visit('v1');
        expect((v.status, v.revision), (VisitStatus.completed, 2));
        expect(v.finishedAt!.toUtc(), DateTime.utc(2026, 10, 16, 8, 20));
        expect(v.finishLatitude, 52);
        expect(v.correctedAt!.toUtc(), DateTime.utc(2026, 10, 16, 10, 30));
        expect(v.durationMs, 20 * 60000);
        expect(await outbox(), ['visit:v1', 'photo:p2']);
      },
    );

    test('only a finished visit can be reopened', () async {
      await draft('v1');
      await expectLater(store.reopen('v1'), throwsStateError);
      await store.cancel('v1', reason: 'r', cancelledAt: now);
      await expectLater(store.reopen('v1'), throwsStateError);
      await draft('v2');
      await store.complete('v2', finishedAt: now);
      await (db.update(db.visits)..where((v) => v.id.equals('v2'))).write(
        const VisitsCompanion(status: Value(VisitStatus.rejected)),
      );
      await expectLater(store.reopen('v2'), throwsStateError);
      await expectLater(store.reopen('none'), throwsStateError);
    });
  });

  group('duration by the monotonic clock (Г4)', () {
    test('counts the time the app is closed or in the background', () async {
      await draft('v1');
      monotonic.advance(const Duration(minutes: 5));
      // The app was killed and started again: a new store, the same clock since boot.
      final again = VisitStore(db, clock: () => now, monotonic: monotonic);
      monotonic.advance(const Duration(minutes: 7));
      await again.complete('v1', finishedAt: now);

      expect((await visit('v1')).durationMs, 12 * 60000);
    });

    test('through a reboot: counted until the last checkpoint plus the time '
        'since boot', () async {
      await draft('v1');
      monotonic.advance(const Duration(minutes: 10));
      await store.saveAnswer('v1', 'ok', true); // a checkpoint
      monotonic.advance(const Duration(minutes: 2)); // lost with the reboot
      monotonic.reboot();
      monotonic.advance(const Duration(minutes: 4));
      final again = VisitStore(db, clock: () => now, monotonic: monotonic);
      await again.checkpoint('v1');
      monotonic.advance(const Duration(minutes: 6));
      expect(again.elapsed(await visit('v1')), const Duration(minutes: 20));
      await again.complete('v1', finishedAt: now);

      expect((await visit('v1')).durationMs, 20 * 60000);
    });

    test('changing the system time does not change it', () async {
      var wall = DateTime.utc(2026, 10, 16, 8);
      final timed = VisitStore(db, clock: () => wall, monotonic: monotonic);
      await draft('v1', using: timed);
      wall = wall.subtract(const Duration(hours: 3));
      monotonic.advance(const Duration(minutes: 9));
      await timed.complete('v1', finishedAt: wall);
      expect((await visit('v1')).durationMs, 9 * 60000);
    });

    test('without the clock there is no duration', () async {
      monotonic.now = null;
      await draft('v1');
      final v = await visit('v1');
      expect((v.durationMs, v.clockAnchorMs), (null, null));
      expect(store.elapsed(v), isNull);
      await store.complete('v1', finishedAt: now);
      expect((await visit('v1')).durationMs, isNull);
    });

    test('a clock that fails for a moment keeps what was counted', () async {
      await draft('v1');
      monotonic.advance(const Duration(minutes: 1));
      await store.checkpoint('v1');
      final saved = monotonic.now;
      monotonic.now = null;
      await store.checkpoint('v1');
      expect(store.elapsed(await visit('v1')), const Duration(minutes: 1));
      monotonic.now = saved! + const Duration(minutes: 1);
      expect(store.elapsed(await visit('v1')), const Duration(minutes: 2));
    });

    test('a checkpoint of a finished visit changes nothing', () async {
      await draft('v1');
      monotonic.advance(const Duration(minutes: 1));
      await store.complete('v1', finishedAt: now);
      monotonic.advance(const Duration(minutes: 30));
      await store.checkpoint('v1');
      await store.checkpoint('none');
      final v = await visit('v1');
      expect(v.durationMs, 60000);
      expect(store.elapsed(v), const Duration(minutes: 1));
    });
  });

  test('the system clock of this platform counts since boot', () {
    final clock = SystemMonotonicClock.instance;
    final first = clock.sinceBoot();
    expect(first, isNotNull);
    expect(first! > Duration.zero, isTrue);
    expect(clock.sinceBoot()! >= first, isTrue);
  });
}
