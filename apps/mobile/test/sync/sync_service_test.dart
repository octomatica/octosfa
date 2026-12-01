import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:dio/dio.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/sync/process_ports.dart';
import 'package:sfa/sync/sync_service.dart';
import 'package:sfa/sync/sync_status.dart';

import '../helpers/fake_api.dart';
import '../helpers/fake_ports.dart';
import '../helpers/sync_harness.dart';

const v1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const v2 = 'aaaaaaaa-0000-4000-8000-000000000002';

final config = File('../../contracts/fixtures/configs/slice1_visit.json')
    .readAsStringSync();

Map<String, Object?> accepted([List<String> missing = const []]) => {
  'missing_photo_ids': missing,
};

Map<String, Object?> rejected(int status, String code) => {
  'statusCode': status,
  'error': 'Error',
  'message': 'rejected',
  'code': code,
};

Map<String, Object?> uploadLink() => {
  'uploaded': false,
  'url': 'https://storage.test/bucket/key.jpg?X-Amz-Signature=s',
  'headers': {'content-type': 'image/jpeg', 'content-length': '100'},
  'expires_at': '2026-10-16T09:15:00Z',
};

Map<String, Object?> uploaded(String id) => {
  'photo_id': id,
  'uploaded_at': '2026-10-16T09:01:00Z',
  'expires_at': '2027-10-16T09:01:00Z',
};

void main() {
  late Directory dir;
  late SyncHarness h;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_sync_test');
    h = await SyncHarness.create(dir);
    h.api.routes[pullPath] = (_, _) => FakeReply(200, pullBody());
  });

  tearDown(() async {
    expect(h.errors, isEmpty);
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  test('ADR-0145 p. 2: a session cut by dispose (the host took OctoSFA off '
      'the screen) is not reported as an error of the sync', () async {
    final answer = Completer<FakeReply>();
    h.api.routes[pullPath] = (_, _) => answer.future;
    final running = h.sync.sync();
    while (!h.api.requests.any((r) => r.path == pullPath)) {
      await Future<void>.delayed(const Duration(milliseconds: 5));
    }

    await h.sync.dispose();
    await h.db.close();
    answer.complete(FakeReply(200, pullBody()));
    await running;

    expect(h.errors, isEmpty);
  });

  /// Routes accepting every visit and photo: upload-url → PUT → complete.
  void serverAcceptsAll(List<String> visitIds, List<String> photoIds) {
    for (final id in visitIds) {
      h.api.routes[visitPath(id)] = (_, _) =>
          FakeReply(201, accepted(photoIds));
    }
    for (final id in photoIds) {
      h.api.routes[uploadUrlPath(id)] = (_, _) => FakeReply(200, uploadLink());
      h.api.routes[completePath(id)] = (_, _) => FakeReply(200, uploaded(id));
    }
  }

  group('order and mutex (S1-M1)', () {
    test('a session goes pull → visits → photos', () async {
      final photos = await h.addVisit(v1, photos: 1);
      serverAcceptsAll([v1], photos);

      await h.sync.sync();

      expect(h.paths, [
        pullPath,
        visitPath(v1),
        uploadUrlPath(photos.single),
        completePath(photos.single),
      ]);
      expect(h.storage.puts, hasLength(1));
      expect(await h.outbox(), isEmpty);
    });

    test(
      'the body of a visit: UTC times, answers, photo metadata, device time',
      () async {
        final photos = await h.addVisit(v1, photos: 1);
        serverAcceptsAll([v1], photos);

        await h.sync.sync();

        final i = h.api.requests.indexWhere((r) => r.path == visitPath(v1));
        final request = h.api.requests[i];
        final body = h.api.bodies[i];
        expect(request.method, 'PUT');
        expect(request.headers['x-device-time'], '2026-10-16T09:00:00.000Z');
        expect(body['started_at'], '2026-10-16T08:40:00.000Z');
        expect(body['finished_at'], '2026-10-16T09:00:00.000Z');
        expect(body['outlet_id'], outletId);
        expect(body['template_key'], 'slice1_visit');
        expect(body['revision'], 1);
        expect(body['start'], {
          'latitude': 52.2,
          'longitude': 21.0,
          'accuracy_m': 8.0,
        });
        expect(body['answers'], [
          {'key': 'shelf_ok', 'product': null, 'value': true},
        ]);
        expect((body['photos'] as List).single, {
          'id': photos.single,
          'question_key': 'shelf_photo_before',
          // ADR-0055 п. 1: a photo of a question; the server reads null as absent.
          'task_id': null,
          'taken_at': '2026-10-16T08:50:00.000Z',
          'location': null,
          'source': 'camera',
        });
      },
    );

    test(
      'one session at a time; triggers during it merge into one more session',
      () async {
        final gate = Completer<void>();
        h.api.routes[pullPath] = (_, _) async {
          await gate.future;
          return FakeReply(200, pullBody());
        };

        final first = h.sync.sync();
        final second = h.sync.sync();
        final third = h.sync.sync(upOnly: true);
        await pumpEventQueue();
        expect(h.api.count(pullPath), 1);
        gate.complete();
        await Future.wait([first, second, third]);

        // The queued session pulls too: one of the merged triggers was not «up only».
        expect(h.api.count(pullPath), 2);
      },
    );

    test('«visit finished» sends without pulling', () async {
      await h.addVisit(v1);
      h.api.routes[visitPath(v1)] = (_, _) => FakeReply(201, accepted());

      await h.sync.sync(upOnly: true);

      expect(h.paths, [visitPath(v1)]);
      // Not a successful sync: there was no pull (ADR-0021 p. 7).
      expect(await h.state(SyncState.lastSuccessAt), isNull);
    });

    test('an error of one visit does not block the others', () async {
      await h.addVisit(v1);
      await h.addVisit(v2);
      h.api.routes[visitPath(v1)] = (_, _) =>
          FakeReply(500, error(500, 'boom'));
      h.api.routes[visitPath(v2)] = (_, _) => FakeReply(201, accepted());

      await h.sync.sync();

      expect((await h.visit(v1)).status, VisitStatus.completed);
      expect((await h.visit(v2)).status, VisitStatus.accepted);
    });

    test(
      'photos of a visit wait until the server accepted the visit',
      () async {
        final photos = await h.addVisit(v1, photos: 1);
        h.api.routes[visitPath(v1)] = (_, _) =>
            FakeReply(503, error(503, 'down'));

        await h.sync.sync(manual: true);

        expect(h.paths, isNot(contains(uploadUrlPath(photos.single))));
        expect((await h.photo(photos.single)).status, PhotoStatus.pending);
      },
    );

    test('a failed pull does not stop sending (ADR-0021 p. 2)', () async {
      await h.addVisit(v1);
      h.api.routes[pullPath] = (_, _) => FakeReply(500, error(500, 'boom'));
      h.api.routes[visitPath(v1)] = (_, _) => FakeReply(201, accepted());

      await h.sync.sync();

      expect((await h.visit(v1)).status, VisitStatus.accepted);
      expect(await h.state(SyncState.lastSuccessAt), isNull);
    });

    test(
      'a session where every request was answered is the last successful one',
      () async {
        await h.sync.sync();

        expect(
          await h.state(SyncState.lastSuccessAt),
          '2026-10-16T09:00:00.000Z',
        );
      },
    );
  });

  group('errors of a visit (RFC-1 table)', () {
    test(
      'no network: the entry stays, retried after 5 s, the phase ends',
      () async {
        await h.addVisit(v1);
        await h.addVisit(v2);
        h.api.routes[visitPath(v1)] = (_, _) => const FakeReply.offline();
        h.api.routes[visitPath(v2)] = (_, _) => FakeReply(201, accepted());

        await h.sync.sync();

        expect(h.api.count(visitPath(v2)), 0);
        final entries = await h.outbox();
        final entry = entries.firstWhere((e) => e.entityId == v1);
        expect(entry.attempts, 1);
        expect(entry.lastError, 'offline');
        expect(
          entry.nextAttemptAt!.toUtc(),
          DateTime.utc(2026, 10, 16, 9, 0, 5),
        );
        expect(entries.where((e) => e.entityId == v2).single.attempts, 0);
      },
    );

    for (final status in [500, 503, 429, 404]) {
      test(
        '$status: retried with growing delays, automatic sessions wait for it',
        () async {
          await h.addVisit(v1);
          h.api.routes[visitPath(v1)] = (_, _) =>
              FakeReply(status, error(status, 'e'));

          await h.sync.sync();
          await h.sync.sync();
          expect(h.api.count(visitPath(v1)), 1, reason: 'not due yet');

          h.clock.now = h.clock.now.add(const Duration(seconds: 5));
          await h.sync.sync();
          expect(h.api.count(visitPath(v1)), 2);

          final entry = (await h.outbox()).single;
          expect(entry.attempts, 2);
          expect(entry.lastError, '$status');
          expect(
            entry.nextAttemptAt!.toUtc(),
            h.clock.now.add(const Duration(seconds: 30)),
          );
          expect((await h.visit(v1)).status, VisitStatus.completed);
        },
      );
    }

    test('a manual sync ignores retry times', () async {
      await h.addVisit(v1);
      h.api.routes[visitPath(v1)] = (_, _) => FakeReply(500, error(500, 'e'));
      await h.sync.sync();

      h.api.routes[visitPath(v1)] = (_, _) => FakeReply(201, accepted());
      await h.sync.sync(manual: true);

      expect((await h.visit(v1)).status, VisitStatus.accepted);
    });

    test('the delay stops growing at 30 minutes', () async {
      await h.addVisit(v1);
      h.api.routes[visitPath(v1)] = (_, _) => FakeReply(500, error(500, 'e'));
      for (var i = 0; i < 7; i++) {
        await h.sync.sync(manual: true);
      }
      final entry = (await h.outbox()).single;
      expect(entry.attempts, 7);
      expect(
        entry.nextAttemptAt!.toUtc(),
        h.clock.now.add(const Duration(minutes: 30)),
      );
    });

    test('401: the token is refreshed and the visit repeated', () async {
      await h.addVisit(v1);
      var calls = 0;
      h.api.routes[visitPath(v1)] = (request, _) {
        calls++;
        return request.headers['Authorization'] == 'Bearer access-2'
            ? FakeReply(201, accepted())
            : FakeReply(401, error(401, 'expired'));
      };

      await h.sync.sync();

      expect(calls, 2);
      expect((await h.visit(v1)).status, VisitStatus.accepted);
    });

    test(
      '401 with a rejected refresh: the session stops, the outbox stays',
      () async {
        await h.addVisit(v1);
        await h.addVisit(v2);
        h.api.routes[visitPath(v1)] = (_, _) =>
            FakeReply(401, error(401, 'expired'));
        h.api.routes[refreshPath] = (_, _) =>
            FakeReply(401, error(401, 'revoked'));
        final expired = h.auth.auth.sessionExpired.first;

        await h.sync.sync();

        await expired;
        expect(h.api.count(visitPath(v2)), 0);
        expect(await h.outbox(), hasLength(2));
        expect((await h.outbox()).every((e) => e.attempts == 0), isTrue);
      },
    );

    test('403: the session stops and the status says «no access»', () async {
      final photos = await h.addVisit(v1, photos: 1);
      h.api.routes[visitPath(v1)] = (_, _) =>
          FakeReply(403, error(403, 'forbidden'));

      await h.sync.sync();

      expect(h.paths, [pullPath, visitPath(v1)]);
      expect(await h.state(SyncState.noAccess), 'true');
      expect((await h.photo(photos.single)).status, PhotoStatus.pending);
      final status = await h.sync.watchStatus().first;
      expect(status.noAccess, isTrue);

      // The next session that gets through clears it.
      h.api.routes[visitPath(v1)] = (_, _) => FakeReply(201, accepted());
      await h.sync.sync();
      expect(await h.state(SyncState.noAccess), isNull);
    });

    for (final (status, code) in [
      (409, 'conflict'),
      (422, 'invalid_answers'),
      (422, 'outlet_not_assigned'),
      (400, null),
    ]) {
      test(
        '$status $code: the visit and its photos are rejected, never repeated',
        () async {
          final photos = await h.addVisit(v1, photos: 2);
          h.api.routes[visitPath(v1)] = (_, _) => FakeReply(
            status,
            code == null ? error(status, 'bad body') : rejected(status, code),
          );

          await h.sync.sync();
          await h.sync.sync(manual: true);

          expect(h.api.count(visitPath(v1)), 1);
          final visit = await h.visit(v1);
          expect(visit.status, VisitStatus.rejected);
          expect(visit.rejection, code ?? '$status');
          for (final id in photos) {
            final photo = await h.photo(id);
            expect(photo.status, PhotoStatus.rejected);
            expect(photo.rejection, 'visit_rejected');
            // Files stay (ADR-0021 p. 5).
            expect(File(photo.filePath).existsSync(), isTrue);
          }
          expect(await h.outbox(), isEmpty);
        },
      );
    }

    test('photos the server already has are done without uploading', () async {
      final photos = await h.addVisit(v1, photos: 2);
      h.api.routes[visitPath(v1)] = (_, _) =>
          FakeReply(200, accepted([photos[1].toUpperCase()]));
      h.api.routes[uploadUrlPath(photos[1])] = (_, _) =>
          FakeReply(200, {'uploaded': true});

      await h.sync.sync();

      final done = await h.photo(photos[0]);
      expect(done.status, PhotoStatus.uploaded);
      expect(File(done.filePath).existsSync(), isFalse);
      expect(h.paths, isNot(contains(uploadUrlPath(photos[0]))));
      expect((await h.photo(photos[1])).status, PhotoStatus.uploaded);
    });

    test(
      'broken local data of one visit is reported and delays only it',
      () async {
        await h.addVisit(v1);
        await h.addVisit(v2);
        await (h.db.update(h.db.answers)..where((a) => a.visitId.equals(v1)))
            .write(const AnswersCompanion(value: Value('{not json')));
        h.api.routes[visitPath(v2)] = (_, _) => FakeReply(201, accepted());

        await h.sync.sync();

        expect(h.errors.single, isA<FormatException>());
        h.errors.clear();
        expect((await h.visit(v2)).status, VisitStatus.accepted);
        final entry = (await h.outbox()).single;
        expect(entry.entityId, v1);
        expect(entry.lastError, 'client_error');
        expect(entry.attempts, 1);
      },
    );

    test(
      'only visits of the signed-in user are sent (ADR-0021 p. 8)',
      () async {
        await h.addVisit(v1, user: 'someone-else');

        await h.sync.sync(manual: true);

        expect(h.paths, [pullPath]);
        expect(await h.outbox(), hasLength(1));
      },
    );
  });

  group('photos (ADR-0018, ADR-0020)', () {
    late String photoId;

    setUp(() async {
      photoId = (await h.addVisit(v1, photos: 1)).single;
      h.api.routes[visitPath(v1)] = (_, _) =>
          FakeReply(201, accepted([photoId]));
    });

    test(
      'upload-url with size and SHA-256, PUT with its headers, then complete',
      () async {
        h.api.routes[uploadUrlPath(photoId)] = (_, _) =>
            FakeReply(200, uploadLink());
        h.api.routes[completePath(photoId)] = (_, _) =>
            FakeReply(200, uploaded(photoId));

        await h.sync.sync();

        final i = h.api.requests.indexWhere(
          (r) => r.path == uploadUrlPath(photoId),
        );
        final body = h.api.bodies[i];
        expect(body['size_bytes'], 100);
        expect(body['sha256'], matches(RegExp(r'^[0-9a-f]{64}$')));
        final j = h.api.requests.indexWhere(
          (r) => r.path == completePath(photoId),
        );
        expect(h.api.bodies[j], body);
        final put = h.storage.puts.single;
        expect(put.url, startsWith('https://storage.test/bucket/key.jpg'));
        expect(put.headers['content-length'], '100');
        expect(put.headers['content-type'], 'image/jpeg');
        expect(put.headers.containsKey('Authorization'), isFalse);
        expect(put.bytes, hasLength(100));
        final photo = await h.photo(photoId);
        expect(photo.status, PhotoStatus.uploaded);
        expect(File(photo.filePath).existsSync(), isFalse);
        expect(await h.outbox(), isEmpty);
      },
    );

    test('uploaded: true — done, complete is not sent', () async {
      h.api.routes[uploadUrlPath(photoId)] = (_, _) =>
          FakeReply(200, {'uploaded': true});

      await h.sync.sync();

      expect(h.api.count(completePath(photoId)), 0);
      expect(h.storage.puts, isEmpty);
      expect((await h.photo(photoId)).status, PhotoStatus.uploaded);
    });

    for (final code in ['not_uploaded', 'size_mismatch']) {
      test('409 $code: uploaded again, rejected after 5 in a row', () async {
        h.api.routes[uploadUrlPath(photoId)] = (_, _) =>
            FakeReply(200, uploadLink());
        h.api.routes[completePath(photoId)] = (_, _) =>
            FakeReply(409, rejected(409, code));

        for (var i = 1; i <= 4; i++) {
          await h.sync.sync(manual: true);
          expect((await h.photo(photoId)).reuploads, i);
          expect((await h.photo(photoId)).status, PhotoStatus.pending);
        }
        await h.sync.sync(manual: true);

        expect(h.storage.puts, hasLength(5));
        final photo = await h.photo(photoId);
        expect(photo.status, PhotoStatus.rejected);
        expect(photo.rejection, code);
        expect(File(photo.filePath).existsSync(), isTrue);
        expect(await h.outbox(), isEmpty);
      });
    }

    for (final (status, code, route) in [
      (404, 'photo_not_found', 'upload-url'),
      (409, 'conflict', 'upload-url'),
      (422, 'too_large', 'upload-url'),
      (404, 'photo_not_found', 'complete'),
      (409, 'conflict', 'complete'),
      (422, 'too_large', 'complete'),
    ]) {
      test('$status $code on $route: rejected at once', () async {
        h.api.routes[uploadUrlPath(photoId)] = (_, _) => route == 'upload-url'
            ? FakeReply(status, rejected(status, code))
            : FakeReply(200, uploadLink());
        h.api.routes[completePath(photoId)] = (_, _) =>
            FakeReply(status, rejected(status, code));

        await h.sync.sync();
        await h.sync.sync(manual: true);

        final photo = await h.photo(photoId);
        expect(photo.status, PhotoStatus.rejected);
        expect(photo.rejection, code);
        expect(h.api.count(uploadUrlPath(photoId)), 1);
      });
    }

    test('403 on a photo stops the session; the photo stays queued', () async {
      h.api.routes[uploadUrlPath(photoId)] = (_, _) =>
          FakeReply(403, error(403, 'forbidden'));

      await h.sync.sync();

      expect(await h.state(SyncState.noAccess), 'true');
      expect((await h.photo(photoId)).status, PhotoStatus.pending);
      expect((await h.outbox()).single.attempts, 0);
    });

    test('403 on pull stops the session before sending', () async {
      h.api.routes[pullPath] = (_, _) =>
          FakeReply(403, error(403, 'forbidden'));

      await h.sync.sync();

      expect(h.paths, [pullPath]);
      expect(await h.state(SyncState.noAccess), 'true');
    });

    test('503 and an unknown 409 code: retried later', () async {
      h.api.routes[uploadUrlPath(photoId)] = (_, _) =>
          FakeReply(503, error(503, 'no storage'));

      await h.sync.sync();

      var entry = (await h.outbox()).single;
      expect(entry.attempts, 1);
      expect(entry.lastError, '503');

      h.api.routes[uploadUrlPath(photoId)] = (_, _) =>
          FakeReply(409, rejected(409, 'something_new'));
      await h.sync.sync(manual: true);
      entry = (await h.outbox()).single;
      expect(entry.attempts, 2);
      expect((await h.photo(photoId)).status, PhotoStatus.pending);
    });

    test('a storage error (expired link) is retried with a new link', () async {
      h.api.routes[uploadUrlPath(photoId)] = (_, _) =>
          FakeReply(200, uploadLink());
      h.api.routes[completePath(photoId)] = (_, _) =>
          FakeReply(200, uploaded(photoId));
      h.storage.status = 403;

      await h.sync.sync();

      expect(h.api.count(completePath(photoId)), 0);
      expect((await h.outbox()).single.lastError, 'storage_403');

      h.storage.status = 200;
      await h.sync.sync(manual: true);
      expect(h.api.count(uploadUrlPath(photoId)), 2);
      expect((await h.photo(photoId)).status, PhotoStatus.uploaded);
    });

    test(
      'no network during the PUT: nothing changes but the retry time',
      () async {
        h.api.routes[uploadUrlPath(photoId)] = (_, _) =>
            FakeReply(200, uploadLink());
        h.storage.status = 0;

        await h.sync.sync();

        expect((await h.outbox()).single.lastError, 'offline');
        final photo = await h.photo(photoId);
        expect(photo.status, PhotoStatus.pending);
        expect(photo.reuploads, 0);
        expect(File(photo.filePath).existsSync(), isTrue);
      },
    );

    test(
      'a lost answer of complete: the repeat finds the photo uploaded',
      () async {
        h.api.routes[uploadUrlPath(photoId)] = (_, _) =>
            FakeReply(200, uploadLink());
        h.api.routes[completePath(photoId)] = (_, _) =>
            const FakeReply.offline();

        await h.sync.sync();
        expect((await h.photo(photoId)).status, PhotoStatus.pending);

        h.api.routes[uploadUrlPath(photoId)] = (_, _) =>
            FakeReply(200, {'uploaded': true});
        await h.sync.sync(manual: true);
        expect((await h.photo(photoId)).status, PhotoStatus.uploaded);
        expect(h.storage.puts, hasLength(1));
      },
    );

    test('a missing file is rejected', () async {
      File((await h.photo(photoId)).filePath).deleteSync();

      await h.sync.sync();

      final photo = await h.photo(photoId);
      expect(photo.status, PhotoStatus.rejected);
      expect(photo.rejection, 'file_missing');
    });
  });

  group('pull (ADR-0019)', () {
    const o1 = '00000000-0000-4000-8000-0000000000a1';
    const o2 = '00000000-0000-4000-8000-0000000000a2';
    const o3 = '00000000-0000-4000-8000-0000000000a3';

    Future<List<String>> outlets() async =>
        [for (final o in await h.db.select(h.db.outlets).get()) o.id]..sort();

    test(
      'pages are applied with their cursor until has_more is false',
      () async {
        final cursors = <Object?>[];
        h.api.routes[pullPath] = (_, body) {
          final cursor = ((body['streams'] as Map)['outlets'] as Map)['cursor'];
          cursors.add(cursor);
          return switch (cursor) {
            null => FakeReply(
              200,
              pullBody(records: [outletJson(o1)], cursor: 'c1', hasMore: true),
            ),
            'c1' => FakeReply(
              200,
              pullBody(records: [outletJson(o2)], cursor: 'c2'),
            ),
            _ => FakeReply(
              200,
              pullBody(records: [], cursor: cursor as String),
            ),
          };
        };

        await h.sync.sync();
        expect(cursors, [null, 'c1']);
        expect(await outlets(), [o1, o2]);
        expect(await h.state(SyncState.cursor(outletsStream)), 'c2');
        final row = await (h.db.select(
          h.db.outlets,
        )..where((o) => o.id.equals(o1))).getSingle();
        expect(row.attributes, '{"format":"big"}');
        expect(row.timezone, 'Europe/Warsaw');

        await h.sync.sync();
        expect(cursors.last, 'c2');
      },
    );

    test('scope_changed: the stream starts over and outlets it no longer delivers go', () async {
      h.api.routes[pullPath] = (_, _) => FakeReply(
        200,
        pullBody(records: [outletJson(o1), outletJson(o2)], cursor: 'c1'),
      );
      await h.sync.sync();
      expect(await outlets(), [o1, o2]);

      final cursors = <Object?>[];
      h.api.routes[pullPath] = (_, body) {
        final cursor = ((body['streams'] as Map)['outlets'] as Map)['cursor'];
        cursors.add(cursor);
        return switch (cursor) {
          'c1' => FakeReply(200, pullBody(cursor: null, scopeChanged: true)),
          null => FakeReply(
            200,
            pullBody(records: [outletJson(o2)], cursor: 'd1', hasMore: true),
          ),
          _ => FakeReply(
            200,
            pullBody(records: [outletJson(o3)], cursor: 'd2'),
          ),
        };
      };
      await h.sync.sync();

      expect(cursors, ['c1', null, 'd1']);
      expect(await outlets(), [o2, o3]);
      expect(await h.state(SyncState.fullFetch(outletsStream)), isNull);
    });

    test('a break in the middle of a refetch keeps the list; the next session completes it', () async {
      h.api.routes[pullPath] = (_, _) => FakeReply(
        200,
        pullBody(records: [outletJson(o1), outletJson(o2)], cursor: 'c1'),
      );
      await h.sync.sync();

      h.api.routes[pullPath] = (_, body) {
        final cursor = ((body['streams'] as Map)['outlets'] as Map)['cursor'];
        return switch (cursor) {
          'c1' => FakeReply(200, pullBody(cursor: null, scopeChanged: true)),
          null => FakeReply(
            200,
            pullBody(records: [outletJson(o2)], cursor: 'd1', hasMore: true),
          ),
          _ => const FakeReply.offline(),
        };
      };
      await h.sync.sync();
      expect(await outlets(), [o1, o2]);

      h.api.routes[pullPath] = (_, _) =>
          FakeReply(200, pullBody(records: [outletJson(o3)], cursor: 'd2'));
      await h.sync.sync();
      expect(await outlets(), [o2, o3]);
    });

    test('the current config is downloaded once with its ETag', () async {
      h.api.routes[pullPath] = (_, _) =>
          FakeReply(200, pullBody(configVersion: 1));
      h.api.routes[configPath(1)] = (_, _) => FakeReply(
        200,
        Map<String, Object?>.from(_decode(config)),
        {'etag': '"row-1"'},
      );

      await h.sync.sync();
      await h.sync.sync();

      expect(h.api.count(configPath(1)), 1);
      final row = await h.db.select(h.db.configVersions).getSingle();
      expect(row.version, 1);
      expect(row.projectId, projectId);
      expect(row.etag, '"row-1"');
      expect(await h.state(SyncState.currentConfig), '1');
    });

    test('a stored version is revalidated with If-None-Match; 304 makes it current', () async {
      await h.db
          .into(h.db.configVersions)
          .insert(
            ConfigVersionsCompanion.insert(
              projectId: projectId,
              version: 1,
              document: config,
              etag: const Value('"row-1"'),
            ),
          );
      h.api.routes[pullPath] = (_, _) =>
          FakeReply(200, pullBody(configVersion: 1));
      h.api.routes[configPath(1)] = (request, _) =>
          request.headers['if-none-match'] == '"row-1"'
          ? const FakeReply(304)
          : FakeReply(500, error(500, 'expected If-None-Match'));

      await h.sync.sync();

      expect(await h.state(SyncState.currentConfig), '1');
      expect(await h.state(SyncState.lastSuccessAt), isNotNull);
    });

    test('a config newer than the app is not stored; visits stay on the previous one', () async {
      await h.db
          .into(h.db.configVersions)
          .insert(
            ConfigVersionsCompanion.insert(
              projectId: projectId,
              version: 1,
              document: config,
            ),
          );
      await h.db
          .into(h.db.syncState)
          .insert(
            SyncStateCompanion.insert(
              key: SyncState.currentConfig,
              value: const Value('1'),
            ),
          );
      h.api.routes[pullPath] = (_, _) =>
          FakeReply(200, pullBody(configVersion: 2));
      h.api.routes[configPath(2)] = (_, _) => FakeReply(200, {
        ..._decode(config),
        'schema_version': 99,
        'config_version': 2,
      });

      await h.sync.sync();
      await h.sync.sync();

      expect(h.api.count(configPath(2)), 1, reason: 'not downloaded again');
      expect(await h.state(SyncState.currentConfig), '1');
      expect(await h.state(SyncState.configUpdateRequired), '2');
      expect(await h.db.select(h.db.configVersions).get(), hasLength(1));
      expect((await h.sync.watchStatus().first).configUpdateRequired, isTrue);
    });

    test(
      'a config that does not parse is not stored and is reported',
      () async {
        h.api.routes[pullPath] = (_, _) =>
            FakeReply(200, pullBody(configVersion: 1));
        h.api.routes[configPath(1)] = (_, _) =>
            FakeReply(200, {'schema_version': 1, 'templates': 'nope'});

        await h.sync.sync();

        expect(h.errors.single, isA<FormatException>());
        h.errors.clear();
        expect(await h.db.select(h.db.configVersions).get(), isEmpty);
        expect(await h.state(SyncState.currentConfig), isNull);
        expect(await h.state(SyncState.lastSuccessAt), isNull);
      },
    );

    test('old configs go unless a draft uses them', () async {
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
      await h.visits.createDraft(
        id: v1,
        userId: userId,
        projectId: projectId,
        outletId: outletId,
        configVersion: 1,
        templateKey: 'slice1_visit',
        startedAt: h.clock.now,
      );
      h.api.routes[pullPath] = (_, _) =>
          FakeReply(200, pullBody(configVersion: 3));
      h.api.routes[configPath(3)] = (_, _) =>
          FakeReply(200, {..._decode(config), 'config_version': 3});

      await h.sync.sync();

      final versions = [
        for (final c in await h.db.select(h.db.configVersions).get()) c.version,
      ]..sort();
      expect(versions, [1, 3]);
    });

    test('pull failure modes leave the cursor where it was', () async {
      h.api.routes[pullPath] = (_, _) =>
          FakeReply(200, pullBody(records: [outletJson(o1)], cursor: 'c1'));
      await h.sync.sync();
      h.api.routes[pullPath] = (_, _) => FakeReply(500, error(500, 'boom'));

      await h.sync.sync();

      expect(await h.state(SyncState.cursor(outletsStream)), 'c1');
      expect(await outlets(), [o1]);
    });
  });

  group('cleanup (ADR-0021 p. 6)', () {
    test('accepted visits older than 7 days without photos to send go, with their files', () async {
      final old = h.clock.now.subtract(const Duration(days: 8));
      final photos = await h.addVisit(v1, photos: 1, finishedAt: old);
      await h.addVisit(v2, finishedAt: old);
      h.api.routes[visitPath(v1)] = (_, _) =>
          FakeReply(201, accepted([photos.single]));
      h.api.routes[visitPath(v2)] = (_, _) => FakeReply(201, accepted());
      h.api.routes[uploadUrlPath(photos.single)] = (_, _) =>
          FakeReply(503, error(503, 'e'));

      await h.sync.sync();

      // v1 still has a photo to send.
      expect((await h.visit(v1)).status, VisitStatus.accepted);
      expect(
        await (h.db.select(h.db.visits)..where((v) => v.id.equals(v2))).get(),
        isEmpty,
      );
      expect(
        await (h.db.select(
          h.db.answers,
        )..where((a) => a.visitId.equals(v2))).get(),
        isEmpty,
      );
    });

    test('an old accepted visit with a rejected photo stays: its file is the only copy', () async {
      final old = h.clock.now.subtract(const Duration(days: 8));
      final photos = await h.addVisit(v1, photos: 1, finishedAt: old);
      h.api.routes[visitPath(v1)] = (_, _) => FakeReply(201, accepted(photos));
      h.api.routes[uploadUrlPath(photos.single)] = (_, _) =>
          FakeReply(422, rejected(422, 'too_large'));

      await h.sync.sync();

      expect((await h.photo(photos.single)).status, PhotoStatus.rejected);
      expect((await h.visit(v1)).status, VisitStatus.accepted);
      expect(
        File((await h.photo(photos.single)).filePath).existsSync(),
        isTrue,
      );
    });

    test('recent, unsent and rejected visits stay', () async {
      final old = h.clock.now.subtract(const Duration(days: 8));
      await h.addVisit(
        v1,
        finishedAt: h.clock.now.subtract(const Duration(days: 6)),
      );
      await h.addVisit(v2, finishedAt: old);
      const v3 = 'aaaaaaaa-0000-4000-8000-000000000003';
      await h.addVisit(v3, finishedAt: old);
      h.api.routes[visitPath(v1)] = (_, _) => FakeReply(201, accepted());
      h.api.routes[visitPath(v2)] = (_, _) => FakeReply(500, error(500, 'e'));
      h.api.routes[visitPath(v3)] = (_, _) =>
          FakeReply(409, rejected(409, 'conflict'));

      await h.sync.sync();

      expect((await h.visit(v1)).status, VisitStatus.accepted);
      expect((await h.visit(v2)).status, VisitStatus.completed);
      expect((await h.visit(v3)).status, VisitStatus.rejected);
    });

    test('ADR-0046: rejected visits and photos go 30 days after the rejection, with their files', () async {
      final old = h.clock.now.subtract(const Duration(days: 40));
      final rejectedPhotos = await h.addVisit(v1, photos: 1, finishedAt: old);
      final keptPhotos = await h.addVisit(v2, photos: 1, finishedAt: old);
      h.api.routes[visitPath(v1)] = (_, _) =>
          FakeReply(422, rejected(422, 'invalid_answers'));
      h.api.routes[visitPath(v2)] = (_, _) =>
          FakeReply(201, accepted(keptPhotos));
      h.api.routes[uploadUrlPath(keptPhotos.single)] = (_, _) =>
          FakeReply(422, rejected(422, 'too_large'));
      await h.sync.sync();
      final rejectedAt = h.clock.now;
      expect((await h.visit(v1)).rejectedAt?.toUtc(), rejectedAt);
      expect(
        (await h.photo(keptPhotos.single)).rejectedAt?.toUtc(),
        rejectedAt,
      );
      final files = [
        (await h.photo(rejectedPhotos.single)).filePath,
        (await h.photo(keptPhotos.single)).filePath,
      ];

      h.clock.now = rejectedAt.add(const Duration(days: 29));
      await h.sync.sync();
      expect((await h.visit(v1)).status, VisitStatus.rejected);
      expect((await h.visit(v2)).status, VisitStatus.accepted);

      h.clock.now = rejectedAt.add(const Duration(days: 30, minutes: 1));
      await h.sync.sync();
      expect(await h.db.select(h.db.visits).get(), isEmpty);
      expect(await h.db.select(h.db.photos).get(), isEmpty);
      expect(files.where((f) => File(f).existsSync()), isEmpty);
    });
  });

  group('deactivated account (ADR-0038, ADR-0046)', () {
    final until = DateTime.utc(2026, 10, 23, 9);

    Map<String, Object?> uploadOnlyTokens() => {
      ...tokensBody('access-up', 'refresh-up'),
      'upload_until': until.toIso8601String(),
    };

    /// The access token of the sign-in expired; the next refresh is upload-only and the pull
    /// answers 403, as the API does for such a token.
    void deactivated() {
      h.clock.now = h.clock.now.add(const Duration(minutes: 20));
      h.api.routes[refreshPath] = (_, _) => FakeReply(200, uploadOnlyTokens());
      h.api.routes[pullPath] = (_, _) => FakeReply(
        403,
        error(403, 'Account deactivated: only the outbox upload is accepted'),
      );
    }

    test('S3-7: the first session finds out in its pull and still sends the outbox', () async {
      await h.addVisit(v1);
      serverAcceptsAll([v1], const []);
      deactivated();

      await h.sync.sync();

      expect((await h.visit(v1)).status, VisitStatus.accepted);
      final status = await h.sync.watchStatus().first;
      expect(status.uploadUntil, until);
      expect(status.noAccess, isFalse);
    });

    test('later sessions skip the pull and only send', () async {
      deactivated();
      await h.sync.sync();
      await h.addVisit(v2);
      serverAcceptsAll([v2], const []);
      h.api.requests.clear();

      await h.sync.sync();

      expect(h.paths, [visitPath(v2)]);
      expect((await h.visit(v2)).status, VisitStatus.accepted);
      // Nothing was pulled: no «last sync» (ADR-0021 p. 7).
      expect(await h.state(SyncState.lastSuccessAt), isNull);
    });

    test('a plain 403 of the pull without the upload window still stops the session', () async {
      await h.addVisit(v1);
      serverAcceptsAll([v1], const []);
      h.api.routes[pullPath] = (_, _) =>
          FakeReply(403, error(403, 'forbidden'));

      await h.sync.sync();

      expect((await h.visit(v1)).status, VisitStatus.completed);
      expect((await h.sync.watchStatus().first).noAccess, isTrue);
    });

    test('S3-7: after the window the refresh answers AccessRevoked: everything local goes', () async {
      final photos = await h.addVisit(v1, photos: 1);
      final file = (await h.photo(photos.single)).filePath;
      h.clock.now = h.clock.now.add(const Duration(minutes: 20));
      h.api.routes[refreshPath] = (_, _) => FakeReply(403, {
        ...error(403, 'Access revoked'),
        'code': 'user_deactivated',
      });
      final revoked = h.auth.auth.accessRevoked.first;

      await h.sync.sync();

      expect(await revoked, 'user_deactivated');
      expect(await h.db.select(h.db.visits).get(), isEmpty);
      expect(await h.db.select(h.db.outbox).get(), isEmpty);
      expect(await h.db.loadSession(), isNull);
      expect(File(file).existsSync(), isFalse);
      expect(await h.auth.store.readRefreshToken(), isNull);
      expect(h.paths, isNot(contains(visitPath(v1))));
    });
  });

  test('the status counts what waits and what was rejected', () async {
    await h.addVisit(v1, photos: 2);
    await h.addVisit(v2, photos: 1);
    final statuses = <SyncStatus>[];
    final sub = h.sync.watchStatus().listen(statuses.add);
    await pumpEventQueue();
    expect(statuses.last, const SyncStatus(pendingVisits: 2, pendingPhotos: 3));

    h.api.routes[visitPath(v1)] = (_, _) => FakeReply(201, accepted());
    h.api.routes[visitPath(v2)] = (_, _) =>
        FakeReply(422, rejected(422, 'invalid_answers'));
    await h.sync.sync();
    await pumpEventQueue();

    expect(
      statuses.last,
      SyncStatus(
        rejectedVisits: 1,
        rejectedPhotos: 1,
        lastSuccessAt: DateTime.utc(2026, 10, 16, 9),
      ),
    );
    expect(statuses.any((s) => s.running), isTrue);
    await sub.cancel();
  });

  group('background (ADR-0022)', () {
    test(
      'uploadSettled: nothing left for the outbox of the signed-in user',
      () async {
        expect(await h.sync.uploadSettled(), isTrue);

        await h.addVisit(v1, photos: 1);
        expect(await h.sync.uploadSettled(), isFalse);

        // Only the photo left: still something to send.
        await (h.db.delete(
          h.db.outbox,
        )..where((o) => o.kind.equalsValue(OutboxKind.visit))).go();
        expect(await h.sync.uploadSettled(), isFalse);

        await h.db
            .into(h.db.syncState)
            .insert(
              SyncStateCompanion.insert(
                key: SyncState.noAccess,
                value: const Value('true'),
              ),
            );
        expect(await h.sync.uploadSettled(), isTrue);
      },
    );

    test('the outbox of another user does not count', () async {
      await h.addVisit(v1, user: '99999999-9999-4999-8999-999999999999');
      expect(await h.sync.uploadSettled(), isTrue);
    });

    test(
      'with a lock, a session waits for the one of another isolate',
      () async {
        final ports = FakePorts();
        final locked = SyncService(
          database: h.db,
          api: h.auth.apiDio,
          storage: Dio()..httpClientAdapter = h.storage,
          clock: h.clock.call,
          lock: SessionLock(ports),
        );
        final release = Completer<void>();
        final other = SessionLock(ports).run(() => release.future);
        await pumpEventQueue();

        final session = locked.sync();
        await Future<void>.delayed(const Duration(milliseconds: 100));
        expect(h.paths, isEmpty);

        release.complete();
        await other;
        await session;
        expect(h.paths, [pullPath]);
        expect(ports.names, isEmpty);
        await locked.dispose();
      },
    );

    test('the indicator of the app re-reads, after its next session, what a background task sent', () async {
      await h.addVisit(v1);
      final locked = SyncService(
        database: h.db,
        api: h.auth.apiDio,
        storage: Dio()..httpClientAdapter = h.storage,
        clock: h.clock.call,
        lock: SessionLock(FakePorts()),
      );
      final statuses = <SyncStatus>[];
      final watching = locked.watchStatus().listen(statuses.add);
      await pumpEventQueue();
      expect(statuses.last.pendingVisits, 1);

      // The background task's own connection sent the visit.
      final background = await AppDatabase.open(
        File('${h.dir.path}/sfa.db'),
        (await h.auth.store.readDatabaseKey())!,
      );
      await background.delete(background.outbox).go();
      await background.close();
      await pumpEventQueue();
      expect(statuses.last.pendingVisits, 1);

      await locked.sync(upOnly: true);
      await pumpEventQueue();
      expect(statuses.last.pendingVisits, 0);
      await watching.cancel();
      await locked.dispose();
    });
  });
}

Map<String, Object?> _decode(String json) =>
    (const JsonDecoder().convert(json) as Map).cast<String, Object?>();
