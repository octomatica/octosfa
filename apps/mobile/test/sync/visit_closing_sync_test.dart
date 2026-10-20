import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';

import '../helpers/fake_api.dart';
import '../helpers/fake_monotonic.dart';
import '../helpers/sync_harness.dart';

// Task 3.11, ADR-0047: a cancelled visit and a correction through the outbox (ADR-0040).

const v1 = 'aaaaaaaa-0000-4000-8000-000000000011';

Map<String, Object?> accepted([List<String> missing = const []]) => {
  'missing_photo_ids': missing,
};

void main() {
  late Directory dir;
  late SyncHarness h;
  late FakeMonotonic monotonic;
  late VisitStore store;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_visit_closing_sync_test');
    h = await SyncHarness.create(dir);
    h.api.routes[pullPath] = (_, _) => FakeReply(200, pullBody());
    monotonic = FakeMonotonic();
    store = VisitStore(h.db, clock: h.clock.call, monotonic: monotonic);
  });

  tearDown(() async {
    expect(h.errors, isEmpty);
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  /// A draft at [outletId] started 20 minutes ago, with an answer and [photos] photo files.
  Future<List<String>> draft({int photos = 0}) async {
    await store.createDraft(
      id: v1,
      userId: userId,
      projectId: projectId,
      outletId: outletId,
      configVersion: 1,
      templateKey: 'slice1_visit',
      startedAt: h.clock.now.subtract(const Duration(minutes: 20)),
      start: const GeoPoint(52.2, 21.0, 8),
    );
    await store.saveAnswer(v1, 'display_ok', true);
    final ids = <String>[];
    for (var i = 0; i < photos; i++) {
      final id = 'bbbbbbbb-0000-4000-8000-00000000000$i';
      final file = File('${dir.path}/$id.jpg')..writeAsBytesSync([i, 1, 2]);
      await store.attachPhoto(
        id: id,
        visitId: v1,
        questionKey: 'shelf_photo_before',
        filePath: file.path,
        takenAt: h.clock.now.subtract(const Duration(minutes: 10)),
      );
      ids.add(id);
    }
    return ids;
  }

  void acceptPhotos(List<String> ids) {
    for (final id in ids) {
      h.api.routes[uploadUrlPath(id)] = (_, _) =>
          FakeReply(200, {'uploaded': true});
    }
  }

  test('S3-4: a cancelled visit goes as a header with the reason, without '
      'answers, photos and finish', () async {
    await draft(photos: 2);
    monotonic.advance(const Duration(minutes: 4, seconds: 30));
    await store.cancel(
      v1,
      reason: 'outlet_closed',
      comment: 'Closed for inventory',
      cancelledAt: h.clock.now,
    );
    Map<String, Object?>? body;
    h.api.routes[visitPath(v1)] = (_, b) {
      body = b;
      return FakeReply(201, accepted());
    };

    await h.sync.sync();

    expect(body, isNotNull);
    expect(body!['status'], 'cancelled');
    expect(body!['revision'], 1);
    expect(body!['cancel_reason'], 'outlet_closed');
    expect(body!['cancel_comment'], 'Closed for inventory');
    expect(body!['cancelled_at'], '2026-10-16T09:00:00.000Z');
    expect(body!['duration_seconds'], 270);
    expect(body!['answers'], isEmpty);
    expect(body!['photos'], isEmpty);
    expect(body!['context'], isNull);
    expect(body!['finished_at'], isNull);
    expect(body!['finish'], isNull);
    expect(body!['corrected_at'], isNull);
    expect((body!['start']! as Map)['latitude'], 52.2);
    final visit = await h.visit(v1);
    expect(visit.status, VisitStatus.accepted);
    expect(visit.cancelledAt, isNotNull);
    expect(await h.outbox(), isEmpty);
    expect(h.paths.where((p) => p.contains('/photos/')), isEmpty);
  });

  test('S3-5: a correction goes whole with revision 2, its time, the first '
      'finish and duration; new photos are uploaded', () async {
    final photos = await draft(photos: 1);
    monotonic.advance(const Duration(minutes: 20));
    await store.complete(v1, finishedAt: h.clock.now);
    h.api.routes[visitPath(v1)] = (_, _) => FakeReply(201, accepted(photos));
    acceptPhotos(photos);
    await h.sync.sync();
    expect((await h.photo(photos.single)).status, PhotoStatus.uploaded);
    final first = Map<String, Object?>.of(lastBodyOf(h, v1));

    h.clock.now = h.clock.now.add(const Duration(hours: 2));
    monotonic.advance(const Duration(hours: 2));
    await store.reopen(v1);
    await store.saveAnswer(v1, 'display_ok', false);
    const added = 'bbbbbbbb-0000-4000-8000-000000000009';
    final file = File('${dir.path}/$added.jpg')..writeAsBytesSync([9]);
    await store.attachPhoto(
      id: added,
      visitId: v1,
      questionKey: 'shelf_photo_after',
      filePath: file.path,
      takenAt: h.clock.now,
    );
    await store.complete(v1, finishedAt: h.clock.now);
    h.api.routes[visitPath(v1)] = (_, _) => FakeReply(200, accepted([added]));
    acceptPhotos([added]);

    await h.sync.sync();

    final body = lastBodyOf(h, v1);
    expect(body['revision'], 2);
    expect(body['corrected_at'], '2026-10-16T11:00:00.000Z');
    expect(body['finished_at'], first['finished_at']);
    expect(body['duration_seconds'], 1200);
    expect(body['status'], isNull);
    expect(
      {for (final a in body['answers']! as List) (a as Map)['key']: a['value']},
      {
        'shelf_photo_before': [photos.single],
        'display_ok': false,
        'shelf_photo_after': [added],
      },
    );
    expect(
      [for (final p in body['photos']! as List) (p as Map)['id']],
      [photos.single, added],
    );
    final visit = await h.visit(v1);
    expect((visit.status, visit.revision), (VisitStatus.accepted, 2));
    expect((await h.photo(added)).status, PhotoStatus.uploaded);
    expect(h.api.count(uploadUrlPath(photos.single)), 1);
    expect(await h.outbox(), isEmpty);
  });

  test('S3-5: a correction after the edit window is rejected with its reason; '
      'its new photos with it', () async {
    await draft();
    await store.complete(v1, finishedAt: h.clock.now);
    h.api.routes[visitPath(v1)] = (_, _) => FakeReply(201, accepted());
    await h.sync.sync();
    await store.reopen(v1);
    const added = 'bbbbbbbb-0000-4000-8000-000000000008';
    final file = File('${dir.path}/$added.jpg')..writeAsBytesSync([8]);
    await store.attachPhoto(
      id: added,
      visitId: v1,
      questionKey: 'shelf_photo_after',
      filePath: file.path,
      takenAt: h.clock.now,
    );
    await store.complete(v1, finishedAt: h.clock.now);
    h.api.routes[visitPath(v1)] = (_, _) => FakeReply(422, {
      'statusCode': 422,
      'error': 'Unprocessable Entity',
      'message': 'The visit can no longer be corrected',
      'code': 'edit_window_closed',
    });

    await h.sync.sync();

    final visit = await h.visit(v1);
    expect(visit.status, VisitStatus.rejected);
    expect(visit.rejection, 'edit_window_closed');
    expect((await h.photo(added)).status, PhotoStatus.rejected);
    expect(file.existsSync(), isTrue);
    expect(await h.outbox(), isEmpty);
  });

  test('«Edit» while the visit is on the way: the answer to the sent revision '
      'does not touch the draft of the next one', () async {
    final photos = await draft(photos: 1);
    await store.complete(v1, finishedAt: h.clock.now);
    h.api.routes[visitPath(v1)] = (_, _) async {
      await store.reopen(v1);
      return FakeReply(201, accepted());
    };

    await h.sync.sync();

    final visit = await h.visit(v1);
    expect((visit.status, visit.revision), (VisitStatus.draft, 2));
    expect((await h.photo(photos.single)).status, PhotoStatus.pending);
    expect(await h.outbox(), isEmpty);
  });

  test('…and a rejection of the sent revision neither', () async {
    await draft();
    await store.complete(v1, finishedAt: h.clock.now);
    h.api.routes[visitPath(v1)] = (_, _) async {
      await store.reopen(v1);
      return FakeReply(409, {
        'statusCode': 409,
        'error': 'Conflict',
        'message': 'conflict',
        'code': 'conflict',
      });
    };

    await h.sync.sync();

    final visit = await h.visit(v1);
    expect((visit.status, visit.rejection), (VisitStatus.draft, null));
  });

  test('the config of a sent visit stays while the visit is on the phone: it '
      'opens for reading and «Edit»', () async {
    final config = File('../../contracts/fixtures/configs/slice1_visit.json')
        .readAsStringSync();
    for (final version in [1, 2]) {
      await h.db
          .into(h.db.configVersions)
          .insert(
            ConfigVersionsCompanion.insert(
              projectId: projectId,
              version: version,
              document: config,
            ),
          );
    }
    await draft();
    await store.complete(v1, finishedAt: h.clock.now);
    h.api.routes[visitPath(v1)] = (_, _) => FakeReply(201, accepted());
    await h.sync.sync();
    h.api.routes[pullPath] = (_, _) =>
        FakeReply(200, pullBody(configVersion: 2));

    await h.sync.sync();

    final versions = [
      for (final c in await h.db.select(h.db.configVersions).get()) c.version,
    ]..sort();
    expect(versions, [1, 2]);
  });
}

/// The body of the last `PUT` of visit [id].
Map<String, Object?> lastBodyOf(SyncHarness h, String id) {
  final path = visitPath(id);
  final index = h.api.requests.lastIndexWhere((r) => r.path == path);
  return h.api.bodies[index];
}
