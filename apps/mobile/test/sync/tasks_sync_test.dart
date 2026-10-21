import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show OrderingTerm, Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/sync/sync_service.dart';

import '../helpers/fake_api.dart';
import '../helpers/pull_server.dart';
import '../helpers/sku_config.dart';
import '../helpers/sync_harness.dart';
import '../helpers/tasks.dart';

const t1 = 'CCCCCCCC-0000-4000-8000-000000000001';
const t2 = 'cccccccc-0000-4000-8000-000000000002';
const t3 = 'cccccccc-0000-4000-8000-000000000003';
const example = 'eeeeeeee-0000-4000-8000-000000000001';

String examplePath(String task) =>
    '/api/mobile/v1/projects/$projectId/tasks/$task/example-photo';

/// Task 4.10 (ADR-0054 p. 5–6, ADR-0055, ADR-0058): the stream `tasks`, example photos and task
/// results in the visit body.
void main() {
  late Directory dir;
  late SyncHarness h;
  late PullServer server;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_tasks_sync_test');
    h = await SyncHarness.create(dir);
    server = PullServer({
      outletsStream: [
        [outletJson(outletId)],
      ],
      tasksStream: [
        [
          taskJson(t1, outlet: outletId.toUpperCase(), photoRequired: true),
          taskJson(
            t2,
            outlet: outletId,
            status: 'done',
            doneAt: '2026-10-16T08:00:00Z',
          ),
        ],
        [taskJson(t3, outlet: outletId, status: 'cancelled')],
      ],
    });
    h.api.routes[pullPath] = (_, body) => server(body);
    h.api.routes[configPath(1)] = (_, _) =>
        FakeReply(200, jsonDecode(skuConfig()) as Map<String, Object?>);
  });

  tearDown(() async {
    expect(h.errors, isEmpty);
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  Future<List<TaskRow>> tasks() => (h.db.select(
    h.db.visitTasks,
  )..orderBy([(t) => OrderingTerm.asc(t.id)])).get();

  test('asked with the other streams; pages are applied as they come, ids in '
      'lower case, statuses as sent', () async {
    await h.sync.sync();

    expect(server.asked.first, contains(tasksStream));
    final rows = await tasks();
    expect(
      [
        for (final t in rows)
          (t.id, t.outletId, t.status, t.photoRequired, t.doneAt?.toUtc()),
      ],
      [
        (t1.toLowerCase(), outletId, TaskStatus.open, true, null),
        (t2, outletId, TaskStatus.done, false, DateTime.utc(2026, 10, 16, 8)),
        (t3, outletId, TaskStatus.cancelled, false, null),
      ],
    );
    expect(rows.first.expiresAt.toUtc(), DateTime.utc(2026, 10, 18, 22));
    expect(await h.state(SyncState.cursor(tasksStream)), 'tasks:2');
  });

  test('a change of a task keeps its downloaded example photo', () async {
    server.pages[tasksStream] = [
      [taskJson(t2, outlet: outletId, examplePhotoId: example)],
      [
        taskJson(
          t2,
          outlet: outletId,
          description: 'Moved to the entrance',
          due: '2026-10-19',
          examplePhotoId: example,
        ),
      ],
    ];
    server.pages[outletsStream] = [];
    // One page per session: the change comes with the second one.
    h.api.routes[pullPath] = (_, body) {
      final reply = server(body);
      final streams = reply.body['streams']! as Map<String, Object?>;
      (streams[tasksStream]! as Map<String, Object?>)['has_more'] = false;
      return reply;
    };
    await h.sync.sync();
    await (h.db.update(h.db.visitTasks))
        .write(const VisitTasksCompanion(examplePath: Value('/kept.jpg')));

    await h.sync.sync();

    final task = (await tasks()).single;
    expect(task.description, 'Moved to the entrance');
    expect(task.dueDate, '2026-10-19');
    expect(task.examplePath, '/kept.jpg');
  });

  test('scope_changed: the refetch deletes the tasks it does not deliver, but '
      'not one a visit on the phone has a result of', () async {
    await h.sync.sync();
    await h.visits.createDraft(
      id: 'v1',
      userId: userId,
      projectId: projectId,
      outletId: outletId,
      configVersion: 1,
      templateKey: 'slice1_visit',
      startedAt: h.clock.now,
    );
    await h.visits.saveTaskComment('v1', t3, 'Saw it cancelled');
    server.scopeChanged.add(tasksStream);
    server.pages[tasksStream] = [
      [taskJson(t2, outlet: outletId)],
    ];

    await h.sync.sync();
    // The session that met scope_changed starts over; the next one ends the refetch.
    await h.sync.sync();

    expect([for (final t in await tasks()) t.id], [t2, t3]);
  });

  group('example photos (ADR-0054 p. 5, ADR-0058 p. 5)', () {
    setUp(() {
      server.pages[tasksStream] = [
        [
          taskJson(
            t2,
            outlet: outletId,
            examplePhotoId: example,
            exampleUploaded: true,
          ),
          // Not uploaded yet and done: not downloaded; set by the worker for someone else: downloaded.
          taskJson(t3, outlet: outletId, examplePhotoId: example),
          taskJson(
            'cccccccc-0000-4000-8000-000000000004',
            outlet: outletId,
            assignee: supervisorId,
            author: userId,
            examplePhotoId: example,
            exampleUploaded: true,
          ),
          taskJson(
            'cccccccc-0000-4000-8000-000000000005',
            outlet: outletId,
            status: 'done',
            examplePhotoId: example,
            exampleUploaded: true,
          ),
        ],
      ];
      h.api.routes[examplePath(t2)] = (_, _) => const FakeReply(200, {
        'url': 'https://storage.test/example.jpg?sig=1',
        'expires_at': '2026-10-16T09:15:00Z',
      });
      h.storage.objects['https://storage.test/example.jpg?sig=1'] = [7, 8, 9];
    });

    test('downloaded after the visits and photos for the worker\'s open '
        'tasks; asked once', () async {
      await h.addVisit('v1');
      h.api.routes[visitPath('v1')] = (_, _) =>
          const FakeReply(200, {'missing_photo_ids': <String>[]});

      await h.sync.sync();

      // The worker's open task, and the one they set: an author sees its example too
      // (ADR-0059 p. 4).
      expect(h.paths.where((p) => p.contains('example-photo')), [
        examplePath(t2),
        examplePath('cccccccc-0000-4000-8000-000000000004'),
      ]);
      expect(
        h.paths.indexOf(examplePath(t2)),
        greaterThan(h.paths.indexOf(visitPath('v1'))),
      );
      final task = (await tasks()).firstWhere((t) => t.id == t2);
      expect(task.examplePath, '${dir.path}/task_examples/$t2-$example.jpg');
      expect(File(task.examplePath!).readAsBytesSync(), [7, 8, 9]);

      await h.sync.sync();
      expect(h.api.count(examplePath(t2)), 1);
    });

    test('a link refused (404) or no storage answer: no file, tried again '
        'next session, the session is not failed', () async {
      h.api.routes[examplePath(t2)] = (_, _) =>
          const FakeReply(404, {'code': 'photo_not_found'});
      await h.sync.sync();
      expect((await tasks()).first.examplePath, isNull);
      expect(await h.state(SyncState.lastSuccessAt), isNotNull);

      h.api.routes[examplePath(t2)] = (_, _) => const FakeReply(200, {
        'url': 'https://storage.test/example.jpg?sig=1',
        'expires_at': '2026-10-16T09:15:00Z',
      });
      h.storage.status = 0;
      await h.sync.sync();
      expect((await tasks()).first.examplePath, isNull);
      expect(Directory('${dir.path}/task_examples').existsSync(), isFalse);

      h.storage.status = 200;
      await h.sync.sync();
      expect((await tasks()).first.examplePath, isNotNull);
    });

    test('a file gone from the disk is downloaded again', () async {
      await h.sync.sync();
      final path = (await tasks()).first.examplePath!;
      File(path).deleteSync();

      await h.sync.sync();

      expect(h.api.count(examplePath(t2)), 2);
      expect(File(path).readAsBytesSync(), [7, 8, 9]);
    });

    test('tasks with the same example photo keep a file each: the cleanup of '
        'one leaves the other\'s', () async {
      const t6 = 'cccccccc-0000-4000-8000-000000000006';
      server.pages[tasksStream]!.first.add(
        taskJson(
          t6,
          outlet: outletId,
          due: '2026-10-25',
          expiresAt: '2026-10-25T22:00:00Z',
          examplePhotoId: example,
          exampleUploaded: true,
        ),
      );
      h.api.routes[examplePath(t6)] = h.api.routes[examplePath(t2)]!;
      await h.sync.sync();
      final paths = {
        for (final t in await tasks())
          if (t.examplePath != null) t.id: t.examplePath!,
      };
      expect(paths.keys, unorderedEquals([t2, t6]));
      expect(paths[t2], isNot(paths[t6]));

      h.clock.now = DateTime.utc(2026, 10, 20, 23);
      server.pages[tasksStream] = [];
      await h.sync.sync();

      expect([for (final t in await tasks()) t.id], [t6]);
      expect(File(paths[t2]!).existsSync(), isFalse);
      expect(File(paths[t6]!).existsSync(), isTrue);
    });

    test('the file goes with its task in the cleanup', () async {
      await h.sync.sync();
      final file = File('${dir.path}/task_examples/$t2-$example.jpg');
      expect(file.existsSync(), isTrue);

      // Two days after the end of the due day (2026-10-18 22:00 UTC).
      h.clock.now = DateTime.utc(2026, 10, 20, 23);
      server.pages[tasksStream] = [];
      await h.sync.sync();

      expect(await tasks(), isEmpty);
      expect(file.existsSync(), isFalse);
    });
  });

  test('cleanup: a task goes a day after the end of its due day, unless a '
      'visit on the phone has a result of it', () async {
    await h.sync.sync();
    await h.visits.createDraft(
      id: 'v1',
      userId: userId,
      projectId: projectId,
      outletId: outletId,
      configVersion: 1,
      templateKey: 'slice1_visit',
      startedAt: h.clock.now,
    );
    await h.visits.saveTaskComment('v1', t2, 'Seen');
    server.pages[tasksStream] = [];

    h.clock.now = DateTime.utc(2026, 10, 19, 21, 59);
    await h.sync.sync();
    expect(await tasks(), hasLength(3));

    h.clock.now = DateTime.utc(2026, 10, 19, 22, 1);
    await h.sync.sync();
    expect([for (final t in await tasks()) t.id], [t2]);
  });

  group('task results in the visit body (ADR-0055 p. 1)', () {
    late Map<String, Object?> sent;

    setUp(() async {
      await h.sync.sync();
      h.api.routes[visitPath('v1')] = (_, body) {
        sent = body;
        return const FakeReply(200, {'missing_photo_ids': <String>[]});
      };
      await h.visits.createDraft(
        id: 'v1',
        userId: userId,
        projectId: projectId,
        outletId: outletId,
        configVersion: 1,
        templateKey: 'slice1_visit',
        startedAt: h.clock.now,
      );
      await h.visits.saveAnswer('v1', 'shelf_ok', true);
    });

    test('results by task id with done and comment; task photos carry the '
        'task, not a question', () async {
      final file = File('${dir.path}/tp.jpg')..writeAsBytesSync([1]);
      await h.visits.attachTaskPhoto(
        id: 'tp1',
        visitId: 'v1',
        taskId: t1.toLowerCase(),
        filePath: file.path,
        takenAt: h.clock.now,
      );
      await h.visits.setTaskDone('v1', t1.toLowerCase(), done: true);
      await h.visits.saveTaskComment('v1', t2, 'Already done by a colleague');
      await h.visits.complete('v1', finishedAt: h.clock.now);

      await h.sync.sync(upOnly: true);

      expect(sent['task_results'], [
        {'task_id': t1.toLowerCase(), 'done': true, 'comment': null},
        {
          'task_id': t2,
          'done': false,
          'comment': 'Already done by a colleague',
        },
      ]);
      final photo = (sent['photos']! as List).single as Map<String, Object?>;
      expect(photo['task_id'], t1.toLowerCase());
      expect(photo['question_key'], isNull);
      expect(photo['source'], 'camera');
    });

    test(
      'a visit without results sends none, as a build before tasks',
      () async {
        await h.visits.complete('v1', finishedAt: h.clock.now);
        await h.sync.sync(upOnly: true);
        expect(sent['task_results'], isNull);
      },
    );
  });
}
