import 'dart:io';

import 'package:drift/drift.dart' show OrderingTerm;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/sync/sync_service.dart';

import '../helpers/fake_api.dart';
import '../helpers/sync_harness.dart';

const v1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const otherUser = '99999999-9999-4999-8999-999999999999';
const pointsPath = '/api/mobile/v1/projects/$projectId/location-points';

/// The phase «location points» of a sync session (L.5, ADR-0124 p. 5–6, G-3, G-5).
void main() {
  late Directory dir;
  late SyncHarness h;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_location_sync_test');
    h = await SyncHarness.create(dir);
    h.api.routes[pullPath] = (_, _) => FakeReply(200, pullBody());
    h.api.routes[pointsPath] = (_, body) => FakeReply(200, {
      'accepted': (body['points']! as List).length,
      'duplicates': 0,
      'skipped': 0,
    });
  });

  tearDown(() async {
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  Future<void> addPoints(
    int count, {
    String user = userId,
    String project = projectId,
    String prefix = 'p',
    DateTime? at,
  }) => h.db.batch((b) {
    final start = at ?? h.clock.now.subtract(const Duration(hours: 1));
    for (var i = 0; i < count; i++) {
      b.insert(
        h.db.locationPoints,
        LocationPointsCompanion.insert(
          id: '$prefix-${i.toString().padLeft(4, '0')}',
          userId: user,
          projectId: project,
          source: 'day_map',
          latitude: 52.23,
          longitude: 21.01,
          accuracyM: 8,
          measuredAt: start.add(Duration(seconds: i)),
        ),
      );
    }
  });

  Future<List<String>> left() async => [
    for (final p in await (h.db.select(
      h.db.locationPoints,
    )..orderBy([(p) => OrderingTerm.asc(p.id)])).get())
      p.id,
  ];

  List<Map<String, Object?>> sentBodies() => [
    for (var i = 0; i < h.api.requests.length; i++)
      if (h.api.requests[i].path == pointsPath) h.api.bodies[i],
  ];

  test('points go in batches of 500, oldest first, and leave the phone once '
      'the server answered', () async {
    await addPoints(1200);

    await h.sync.sync();

    final bodies = sentBodies();
    expect(
      [for (final b in bodies) (b['points']! as List).length],
      [500, 500, 200],
    );
    final first = (bodies.first['points']! as List).first as Map;
    expect(first, {
      'id': 'p-0000',
      'source': 'day_map',
      'lat': 52.23,
      'lon': 21.01,
      'accuracy_m': 8.0,
      'measured_at': '2026-10-16T08:00:00.000Z',
      'visit_id': null,
    });
    final i = h.api.requests.indexWhere((r) => r.path == pointsPath);
    expect(h.api.requests[i].method, 'POST');
    expect(
      h.api.requests[i].headers['x-device-time'],
      '2026-10-16T09:00:00.000Z',
    );
    expect(await left(), isEmpty);
    expect(h.errors, isEmpty);
  });

  test('a session goes visits → points → photos (RFC-1)', () async {
    final photos = await h.addVisit(v1, photos: 1);
    h.api.routes[visitPath(v1)] = (_, _) =>
        FakeReply(201, {'missing_photo_ids': photos});
    h.api.routes[uploadUrlPath(photos.single)] = (_, _) => FakeReply(200, {
      'uploaded': false,
      'url': 'https://storage.test/bucket/key.jpg?X-Amz-Signature=s',
      'headers': {'content-type': 'image/jpeg', 'content-length': '100'},
      'expires_at': '2026-10-16T09:15:00Z',
    });
    h.api.routes[completePath(photos.single)] = (_, _) => FakeReply(200, {
      'photo_id': photos.single,
      'uploaded_at': '2026-10-16T09:01:00Z',
      'expires_at': '2027-10-16T09:01:00Z',
    });
    await addPoints(1);

    await h.sync.sync();

    expect(h.paths, [
      pullPath,
      visitPath(v1),
      pointsPath,
      uploadUrlPath(photos.single),
      completePath(photos.single),
    ]);
    expect(h.errors, isEmpty);
  });

  test('a duplicate or skipped point counts as done: the whole batch goes '
      '(G-3, G-5)', () async {
    await addPoints(3);
    h.api.routes[pointsPath] = (_, _) =>
        FakeReply(200, {'accepted': 0, 'duplicates': 1, 'skipped': 2});

    await h.sync.sync();

    expect(await left(), isEmpty);
  });

  test('only the points of the signed-in user in their project are sent; the '
      'others wait for their user (ADR-0021 p. 8)', () async {
    await addPoints(2);
    await addPoints(1, user: otherUser, prefix: 'other');
    await addPoints(1, project: otherUser, prefix: 'elsewhere');

    await h.sync.sync();

    final [body] = sentBodies();
    expect(
      [for (final p in body['points']! as List) (p as Map)['id']],
      ['p-0000', 'p-0001'],
    );
    expect(await left(), ['elsewhere-0000', 'other-0000']);
  });

  test('no points: no request', () async {
    await h.sync.sync();

    expect(h.paths, [pullPath]);
  });

  group('failures (ADR-0124 p. 6)', () {
    test('no network: the points stay; automatic sessions wait for the '
        'phase\'s retry time, a manual one does not', () async {
      await addPoints(2);
      var answer = const FakeReply.offline();
      h.api.routes[pointsPath] = (_, _) => answer;

      await h.sync.sync();
      expect(await left(), hasLength(2));
      expect(await h.state(SyncState.locationAttempts), '1');
      expect(
        await h.state(SyncState.locationNextAttempt),
        '2026-10-16T09:00:05.000Z',
      );

      await h.sync.sync();
      expect(h.api.count(pointsPath), 1);

      h.clock.now = h.clock.now.add(const Duration(seconds: 5));
      await h.sync.sync();
      expect(h.api.count(pointsPath), 2);
      expect(await h.state(SyncState.locationAttempts), '2');

      answer = const FakeReply(200, {
        'accepted': 2,
        'duplicates': 0,
        'skipped': 0,
      });
      await h.sync.sync(manual: true);
      expect(h.api.count(pointsPath), 3);
      expect(await left(), isEmpty);
      expect(await h.state(SyncState.locationAttempts), isNull);
      expect(await h.state(SyncState.locationNextAttempt), isNull);
      expect(h.errors, isEmpty);
    });

    test(
      '5xx and 429 wait as well; the session is not a successful sync',
      () async {
        for (final status in [500, 429]) {
          await addPoints(1, prefix: 's$status');
          h.api.routes[pointsPath] = (_, _) => FakeReply(status);

          await h.sync.sync(manual: true);

          expect(await left(), contains('s$status-0000'));
        }
        expect(await h.state(SyncState.lastSuccessAt), isNull);
        expect(h.errors, isEmpty);
      },
    );

    test(
      '400: the batch is dropped and reported without coordinates',
      () async {
        await addPoints(2);
        h.api.routes[pointsPath] = (_, _) => FakeReply(400, {
          'statusCode': 400,
          'error': 'Bad Request',
          'message': 'body/points/0 must have required property',
        });

        await h.sync.sync();

        expect(await left(), isEmpty);
        final [error] = h.errors;
        expect(error, isA<LocationBatchRefused>());
        expect('$error', isNot(contains('52.23')));
        expect(await h.state(SyncState.locationAttempts), isNull);
      },
    );

    test('403: the session stops, the points stay', () async {
      await addPoints(1);
      h.api.routes[pointsPath] = (_, _) => FakeReply(403, {
        'statusCode': 403,
        'error': 'Forbidden',
        'message': 'no',
        'code': 'forbidden',
      });

      await h.sync.sync();

      expect(await left(), hasLength(1));
      expect(await h.state(SyncState.noAccess), 'true');
      expect(h.errors, isEmpty);
    });
  });

  test(
    'a failure of the phase does not hold the photos (ADR-0124 p. 6)',
    () async {
      final photos = await h.addVisit(v1, photos: 1);
      h.api.routes[visitPath(v1)] = (_, _) =>
          FakeReply(201, {'missing_photo_ids': photos});
      h.api.routes[uploadUrlPath(photos.single)] = (_, _) => FakeReply(200, {
        'uploaded': false,
        'url': 'https://storage.test/bucket/key.jpg?X-Amz-Signature=s',
        'headers': {'content-type': 'image/jpeg', 'content-length': '100'},
        'expires_at': '2026-10-16T09:15:00Z',
      });
      h.api.routes[completePath(photos.single)] = (_, _) => FakeReply(200, {
        'photo_id': photos.single,
        'uploaded_at': '2026-10-16T09:01:00Z',
        'expires_at': '2027-10-16T09:01:00Z',
      });
      h.api.routes[pointsPath] = (_, _) => const FakeReply(503);
      await addPoints(1);

      await h.sync.sync();

      expect(await left(), hasLength(1));
      expect((await h.photo(photos.single)).status, PhotoStatus.uploaded);
      expect(h.errors, isEmpty);
    },
  );

  test(
    'a failure on the second batch: the first is gone, the rest waits',
    () async {
      await addPoints(700);
      var calls = 0;
      h.api.routes[pointsPath] = (_, _) => ++calls == 1
          ? const FakeReply(200, {
              'accepted': 500,
              'duplicates': 0,
              'skipped': 0,
            })
          : const FakeReply(500);

      await h.sync.sync();

      final rest = await left();
      expect(rest, hasLength(200));
      expect(rest.first, 'p-0500');
      expect(await h.state(SyncState.locationAttempts), '1');
    },
  );

  test(
    '401 with the refresh rejected: the session stops, the points stay',
    () async {
      await addPoints(1);
      h.api.routes[refreshPath] = (_, _) => const FakeReply(401, {
        'statusCode': 401,
        'error': 'Unauthorized',
        'message': 'expired',
      });
      h.api.routes[pointsPath] = (_, _) => const FakeReply(401, {
        'statusCode': 401,
        'error': 'Unauthorized',
        'message': 'expired',
      });

      await h.sync.sync(upOnly: true);

      expect(await left(), hasLength(1));
      expect(await h.state(SyncState.locationAttempts), isNull);
    },
  );

  test('a background task is not done while points wait (ADR-0022)', () async {
    expect(await h.sync.uploadSettled(), isTrue);
    await addPoints(1, user: otherUser, prefix: 'other');
    expect(await h.sync.uploadSettled(), isTrue);
    await addPoints(1);
    expect(await h.sync.uploadSettled(), isFalse);
  });

  test('the cleanup drops points older than 14 days, also of other users '
      '(p. 5)', () async {
    h.api.routes[pointsPath] = (_, _) => const FakeReply.offline();
    await addPoints(
      1,
      prefix: 'old',
      user: otherUser,
      at: h.clock.now.subtract(const Duration(days: 15)),
    );
    await addPoints(1, prefix: 'new', user: otherUser);

    await h.sync.sync();

    expect(await left(), ['new-0000']);
  });
}
