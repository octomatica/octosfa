import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/team.dart';
import 'package:sfa/sync/sync_service.dart';
import 'package:sfa/sync/sync_status.dart';

import '../helpers/fake_api.dart';
import '../helpers/pull_server.dart';
import '../helpers/sku_config.dart';
import '../helpers/sync_harness.dart';
import '../helpers/tasks.dart';

const member = 'dddddddd-0000-4000-8000-000000000001';
const teamOutlet = '44444444-4444-4444-8444-444444444444';
const task = 'cccccccc-0000-4000-8000-0000000000a1';
const photo = 'eeeeeeee-0000-4000-8000-0000000000a1';

String taskPath(String id) => '/api/mobile/v1/projects/$projectId/tasks/$id';

String exampleUrlPath(String id) =>
    '/api/mobile/v1/projects/$projectId/tasks/$id/example-photo/upload-url';

String exampleCompletePath(String id) =>
    '/api/mobile/v1/projects/$projectId/tasks/$id/example-photo/complete';

Map<String, Object?> teamStatus({String? lastSync = '2026-10-16T08:30:00Z'}) =>
    {
      'computed_at': '2026-10-16T09:00:00Z',
      'date': '2026-10-16',
      'members': [
        {
          'user_id': member.toUpperCase(),
          'planned': 8,
          'planned_done': 3,
          'completed': 4,
          'outside_geofence': 1,
          'last_visit': {
            'outlet_id': teamOutlet,
            'outlet_name': 'Team Shop',
            'started_at': '2026-10-16T08:00:00Z',
            'finished_at': '2026-10-16T08:20:00Z',
          },
          'last_sync_at': lastSync,
        },
      ],
    };

Map<String, Object?> planJson(String id, String user, String outlet) => {
  'id': id,
  'user_id': user,
  'outlet_id': outlet,
  'date': '2026-10-16',
  'template_key': null,
  'position': 1,
  'active': true,
};

Map<String, Object?> rejected(int status, String code) => {
  'statusCode': status,
  'error': 'Error',
  'message': 'rejected',
  'code': code,
};

/// Task 4.11 (ADR-0056, ADR-0059): the supervisor's pull — `team: true`, stream `team`,
/// `team_status`, `own` and `user_id` — and tasks set and changed on the phone through the outbox.
void main() {
  late Directory dir;
  late SyncHarness h;
  late PullServer server;
  late TeamData team;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_team_sync_test');
    h = await SyncHarness.create(dir);
    server = PullServer({
      outletsStream: [
        [
          outletJson(outletId),
          {...outletJson(teamOutlet, name: 'Team Shop'), 'own': false},
        ],
      ],
      plansStream: [
        [
          planJson('aaaaaaaa-0000-4000-8000-0000000000b1', userId, outletId),
          planJson(
            'aaaaaaaa-0000-4000-8000-0000000000b2',
            member.toUpperCase(),
            teamOutlet,
          ),
        ],
      ],
      teamStream: [
        [
          {
            'id': member.toUpperCase(),
            'name': 'Anna',
            'role': 'field_worker',
            'supervisor_id': userId,
          },
        ],
      ],
    })..teamStatus = teamStatus();
    h.api.routes[pullPath] = (_, body) => server(body);
    h.api.routes[configPath(1)] = (_, _) =>
        FakeReply(200, jsonDecode(skuConfig()) as Map<String, Object?>);
    team = TeamData(h.db, clock: h.clock.call);
  });

  tearDown(() async {
    expect(h.errors, isEmpty);
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  group('pull of a supervisor (ADR-0056, ADR-0059 p. 1–2)', () {
    test('every request says team: true and asks the stream team; the team, '
        'own outlets, whose plan and team_status are stored', () async {
      await h.sync.sync();

      expect(server.teamFlags, everyElement(isTrue));
      expect(server.asked.first, contains(teamStream));
      final outlets = {
        for (final o in await h.db.select(h.db.outlets).get()) o.id: o.own,
      };
      expect(outlets, {outletId: true, teamOutlet: false});
      final plans = {
        for (final p in await h.db.select(h.db.visitPlans).get())
          p.outletId: p.userId,
      };
      expect(plans, {outletId: userId, teamOutlet: member});
      final members = await h.db.select(h.db.teamMembers).get();
      expect(members.single.id, member);
      expect(members.single.role, TeamRole.fieldWorker);
      expect(members.single.supervisorId, userId);

      expect(await team.watchSupervisor().first, isTrue);
      final view = (await team.watchTeam().first)!;
      expect(view.computedAt, DateTime.utc(2026, 10, 16, 9));
      final anna = view.members.single;
      expect(anna.name, 'Anna');
      expect((anna.planned, anna.plannedDone, anna.unplanned), (8, 3, 1));
      expect(anna.outsideGeofence, 1);
      expect(anna.lastVisit!.outletName, 'Team Shop');
      expect(anna.lastSyncAt, DateTime.utc(2026, 10, 16, 8, 30));
    });

    test('a pull without team_status: not a supervisor (any more), the tab '
        'goes', () async {
      await h.sync.sync();
      expect(await h.state(SyncState.teamStatus), isNotNull);

      server.teamStatus = null;
      await h.sync.sync();

      expect(await h.state(SyncState.teamStatus), isNull);
      expect(await team.watchSupervisor().first, isFalse);
      expect(await team.watchTeam().first, isNull);
    });

    test(
      'scope_changed of team: refetched, a member who left is gone',
      () async {
        await h.sync.sync();
        server.pages[teamStream] = [[]];
        server.scopeChanged.add(teamStream);

        await h.sync.sync();

        expect(await h.db.select(h.db.teamMembers).get(), isEmpty);
      },
    );
  });

  group('tasks set on the phone (ADR-0059 p. 4)', () {
    Future<void> setTask({String? examplePath}) => team.setTask(
      id: task,
      userId: userId,
      projectId: projectId,
      assigneeId: member,
      outletId: teamOutlet,
      dueDate: '2026-10-17',
      description: '  Photograph the new display  ',
      photoRequired: true,
      examplePhotoId: examplePath == null ? null : photo,
      examplePath: examplePath,
    );

    void serverSets({int status = 201, bool uploaded = false}) {
      h.api.routes[taskPath(task)] = (_, body) => FakeReply(
        status,
        taskJson(
          task,
          outlet: teamOutlet,
          assignee: member,
          author: userId,
          due: body['due_date'] as String? ?? '2026-10-17',
          description:
              body['description'] as String? ?? 'Photograph the new display',
          photoRequired: true,
          status: body['status'] as String? ?? 'open',
          examplePhotoId: body['example_photo_id'] as String?,
          exampleUploaded: uploaded,
        ),
      );
    }

    test('PUT goes before the visits with the body as set (a date, no '
        'example); the answer is the task on the phone', () async {
      await setTask();
      await h.addVisit('v1');
      h.api.routes[visitPath('v1')] = (_, _) =>
          const FakeReply(200, {'missing_photo_ids': <String>[]});
      serverSets();

      await h.sync.sync();

      final put = h.api.requests.indexWhere((r) => r.path == taskPath(task));
      final visit = h.api.requests.indexWhere((r) => r.path == visitPath('v1'));
      expect(put, lessThan(visit));
      expect(h.api.requests[put].method, 'PUT');
      expect(h.api.bodies[put], {
        'assignee_id': member,
        'outlet_id': teamOutlet,
        'due_date': '2026-10-17',
        'description': 'Photograph the new display',
        'photo_required': true,
      });
      expect(await h.db.select(h.db.taskUploads).get(), isEmpty);
      expect(await h.outbox(), isEmpty);
      final stored = await h.db.select(h.db.visitTasks).getSingle();
      expect((stored.id, stored.authorId), (task, userId));
      final shown = (await team.watchSetTasks(userId).first).single;
      expect(shown.state, SetTaskState.open);
      expect(shown.assigneeName, 'Anna');
    });

    test('offline: the task waits, counted in the status; a repeat sends the '
        'same body', () async {
      await setTask();
      h.api.routes[taskPath(task)] = (_, _) => const FakeReply.offline();

      await h.sync.sync();

      expect((await h.outbox()).single.lastError, 'offline');
      expect((await h.sync.watchStatus().first).pendingTasks, 1);
      expect(await h.sync.uploadSettled(), isFalse);
      expect(
        (await team.watchSetTasks(userId).first).single.state,
        SetTaskState.notSent,
      );

      final first = h
          .api
          .bodies[h.api.requests.indexWhere((r) => r.path == taskPath(task))];
      serverSets(status: 200);
      await h.sync.sync(manual: true);

      final bodies = [
        for (final (i, r) in h.api.requests.indexed)
          if (r.path == taskPath(task)) h.api.bodies[i],
      ];
      expect(bodies, [first, first]);
      expect((await h.sync.watchStatus().first).pendingTasks, 0);
      expect(await h.sync.uploadSettled(), isTrue);
    });

    for (final (status, code) in [
      (422, 'invalid_assignee'),
      (409, 'conflict'),
      (403, null),
    ]) {
      test('$status ${code ?? ''}: refused for good, shown with the reason; '
          'the session goes on', () async {
        final file = File('${dir.path}/example.jpg')..writeAsBytesSync([1, 2]);
        await setTask(examplePath: file.path);
        await team.changeTask(
          taskId: task,
          userId: userId,
          projectId: projectId,
          cancel: true,
        );
        await h.addVisit('v1');
        h.api.routes[visitPath('v1')] = (_, _) =>
            const FakeReply(200, {'missing_photo_ids': <String>[]});
        h.api.routes[taskPath(task)] = (_, _) => FakeReply(
          status,
          code == null
              ? {'statusCode': 403, 'error': 'Forbidden', 'message': 'no'}
              : rejected(status, code),
        );

        await h.sync.sync();

        expect(h.api.count(visitPath('v1')), 1);
        expect(await h.state(SyncState.noAccess), isNull);
        expect(await h.outbox(), isEmpty);
        expect(await h.db.select(h.db.taskChanges).get(), isEmpty);
        expect(file.existsSync(), isFalse);
        final shown = (await team.watchSetTasks(userId).first).single;
        expect(shown.state, SetTaskState.rejected);
        expect(shown.rejection, code ?? '403');
        expect(shown.canChange, isFalse);

        // Kept as long as a rejected visit.
        h.clock.now = h.clock.now.add(const Duration(days: 31));
        await h.sync.sync();
        expect(await h.db.select(h.db.taskUploads).get(), isEmpty);
      });
    }

    test('a deactivated account (upload only) keeps its tasks on the phone and '
        'still sends its visits', () async {
      await setTask();
      await h.addVisit('v1');
      h.api.routes[visitPath('v1')] = (_, _) =>
          const FakeReply(200, {'missing_photo_ids': <String>[]});
      await h.db
          .into(h.db.syncState)
          .insertOnConflictUpdate(
            SyncStateCompanion.insert(
              key: SyncState.uploadUntil,
              value: const Value('2026-10-25T00:00:00.000Z'),
            ),
          );

      await h.sync.sync();

      expect(h.api.count(visitPath('v1')), 1);
      expect(h.api.count(taskPath(task)), 0);
      expect(
        (await h.db.select(h.db.taskUploads).getSingle()).status,
        TaskUploadStatus.pending,
      );
      expect([for (final e in await h.outbox()) e.kind], [OutboxKind.task]);
    });

    test('a 403 that revokes the access stops the session', () async {
      await setTask();
      h.api.routes[taskPath(task)] = (_, _) =>
          FakeReply(403, rejected(403, 'user_deactivated'));

      await h.sync.sync();

      expect(await h.state(SyncState.noAccess), 'true');
      expect((await h.outbox()).single.kind, OutboxKind.task);
    });

    test('a 500 waits for its retry time', () async {
      await setTask();
      h.api.routes[taskPath(task)] = (_, _) => const FakeReply(500);

      await h.sync.sync();

      final entry = (await h.outbox()).single;
      expect((entry.attempts, entry.lastError), (1, '500'));
      expect(entry.nextAttemptAt, isNotNull);
    });

    test('the example photo uploads after the visits, then is the example of '
        'the task on the phone', () async {
      final path = '${dir.path}/task_examples/$task-$photo.jpg';
      File(path)
        ..createSync(recursive: true)
        ..writeAsBytesSync(List.filled(50, 3));
      await setTask(examplePath: path);
      await h.addVisit('v1');
      h.api.routes[visitPath('v1')] = (_, _) =>
          const FakeReply(200, {'missing_photo_ids': <String>[]});
      serverSets();
      h.api.routes[exampleUrlPath(task)] = (_, body) {
        expect(body['size_bytes'], 50);
        return FakeReply(200, {
          'uploaded': false,
          'url': 'https://storage.test/example-up.jpg?sig=1',
          'headers': {'content-type': 'image/jpeg'},
          'expires_at': '2026-10-16T09:15:00Z',
        });
      };
      h.api.routes[exampleCompletePath(task)] = (_, _) => const FakeReply(200, {
        'photo_id': photo,
        'uploaded_at': '2026-10-16T09:01:00Z',
        'expires_at': '2027-10-16T09:01:00Z',
      });

      await h.sync.sync();

      final order = h.paths.where(
        (p) =>
            p == taskPath(task) ||
            p == visitPath('v1') ||
            p == exampleUrlPath(task) ||
            p == exampleCompletePath(task),
      );
      expect(order, [
        taskPath(task),
        visitPath('v1'),
        exampleUrlPath(task),
        exampleCompletePath(task),
      ]);
      expect(
        h.api.bodies[h.api.requests.indexWhere(
          (r) => r.path == taskPath(task),
        )]['example_photo_id'],
        photo,
      );
      expect(h.storage.puts.single.bytes, List.filled(50, 3));
      expect(await h.db.select(h.db.taskUploads).get(), isEmpty);
      expect(await h.outbox(), isEmpty);
      final stored = await h.db.select(h.db.visitTasks).getSingle();
      expect(stored.examplePath, path);
      expect(File(path).existsSync(), isTrue);
    });

    test('the example photo refused: the task stays without it', () async {
      final path = '${dir.path}/task_examples/$task-$photo.jpg';
      File(path)
        ..createSync(recursive: true)
        ..writeAsBytesSync([1]);
      await setTask(examplePath: path);
      serverSets();
      h.api.routes[exampleUrlPath(task)] = (_, _) =>
          FakeReply(422, rejected(422, 'too_large'));

      await h.sync.sync();

      expect(await h.db.select(h.db.taskUploads).get(), isEmpty);
      expect(await h.outbox(), isEmpty);
      expect(File(path).existsSync(), isFalse);
      expect(
        (await h.db.select(h.db.visitTasks).getSingle()).examplePath,
        isNull,
      );
    });

    test('tasks of another user stay until they sign in again', () async {
      await h.db
          .into(h.db.taskUploads)
          .insert(
            TaskUploadsCompanion.insert(
              id: task,
              userId: 'someone-else',
              projectId: projectId,
              assigneeId: member,
              outletId: teamOutlet,
              dueDate: '2026-10-17',
              description: 'x',
              photoRequired: false,
              status: TaskUploadStatus.pending,
              createdAt: DateTime.utc(2026),
            ),
          );
      await h.db
          .into(h.db.outbox)
          .insert(
            OutboxCompanion.insert(
              kind: OutboxKind.task,
              entityId: task,
              createdAt: DateTime.utc(2026),
            ),
          );

      await h.sync.sync();

      expect(h.api.count(taskPath(task)), 0);
      expect(await h.outbox(), hasLength(1));
    });
  });

  group('changes of tasks (ADR-0059 p. 5)', () {
    Future<void> storeTask({String status = 'open'}) => h.db
        .into(h.db.visitTasks)
        .insert(
          VisitTasksCompanion.insert(
            id: task,
            assigneeId: member,
            authorId: userId,
            outletId: teamOutlet,
            dueDate: '2026-10-17',
            expiresAt: DateTime.utc(2026, 10, 17, 22),
            description: 'Old text',
            photoRequired: false,
            status: TaskStatus.values.byName(status),
            examplePhotoUploaded: false,
          ),
        );

    test('merged offline; PATCH sends only what changed; the answer replaces '
        'the task', () async {
      await storeTask();
      await team.changeTask(
        taskId: task,
        userId: userId,
        projectId: projectId,
        description: 'New text',
      );
      await team.changeTask(
        taskId: task,
        userId: userId,
        projectId: projectId,
        dueDate: '2026-10-18',
      );
      expect(await h.outbox(), hasLength(1));
      final shown = (await team.watchSetTasks(userId).first).single;
      expect((shown.description, shown.dueDate), ('New text', '2026-10-18'));
      expect(shown.changePending, isTrue);
      h.api.routes[taskPath(task)] = (request, body) {
        expect(request.method, 'PATCH');
        expect(body, {'description': 'New text', 'due_date': '2026-10-18'});
        return FakeReply(
          200,
          taskJson(
            task,
            outlet: teamOutlet,
            assignee: member,
            author: userId,
            due: '2026-10-18',
            description: 'New text',
          ),
        );
      };

      await h.sync.sync();

      expect(await h.db.select(h.db.taskChanges).get(), isEmpty);
      expect(await h.outbox(), isEmpty);
      final stored = await h.db.select(h.db.visitTasks).getSingle();
      expect((stored.description, stored.dueDate), ('New text', '2026-10-18'));
    });

    test('a cancel; 409 task_closed drops the change, the task stays as the '
        'server has it', () async {
      await storeTask(status: 'done');
      server.pages[tasksStream] = [
        [
          taskJson(
            task,
            outlet: teamOutlet,
            assignee: member,
            author: userId,
            status: 'done',
          ),
        ],
      ];
      await team.changeTask(
        taskId: task,
        userId: userId,
        projectId: projectId,
        cancel: true,
      );
      expect(
        (await team.watchSetTasks(userId).first).single.state,
        SetTaskState.cancelled,
      );
      h.api.routes[taskPath(task)] = (_, body) {
        expect(body, {'status': 'cancelled'});
        return FakeReply(409, rejected(409, 'task_closed'));
      };

      await h.sync.sync();

      expect(await h.outbox(), isEmpty);
      expect(
        (await team.watchSetTasks(userId).first).single.state,
        SetTaskState.done,
      );
    });

    test(
      'a change of a task not on the server yet waits for its PUT',
      () async {
        await team.setTask(
          id: task,
          userId: userId,
          projectId: projectId,
          assigneeId: member,
          outletId: teamOutlet,
          dueDate: '2026-10-17',
          description: 'Text',
          photoRequired: false,
        );
        await team.changeTask(
          taskId: task,
          userId: userId,
          projectId: projectId,
          cancel: true,
        );
        var calls = <String>[];
        h.api.routes[taskPath(task)] = (request, body) {
          calls.add(request.method);
          return request.method == 'PUT'
              ? const FakeReply(500)
              : FakeReply(
                  200,
                  taskJson(
                    task,
                    outlet: teamOutlet,
                    assignee: member,
                    author: userId,
                    status: 'cancelled',
                  ),
                );
        };

        await h.sync.sync();
        expect(calls, ['PUT']);

        calls = [];
        h.api.routes[pullPath] = (_, body) => server(body);
        final put = h.api.routes[taskPath(task)]!;
        h.api.routes[taskPath(task)] = (request, body) {
          if (request.method == 'PATCH') return put(request, body);
          calls.add('PUT');
          return FakeReply(
            201,
            taskJson(
              task,
              outlet: teamOutlet,
              assignee: member,
              author: userId,
            ),
          );
        };
        await h.sync.sync(manual: true);

        expect(calls, ['PUT', 'PATCH']);
        expect(await h.outbox(), isEmpty);
        expect(
          (await h.db.select(h.db.visitTasks).getSingle()).status,
          TaskStatus.cancelled,
        );
      },
    );

    test('a change made while its PATCH was on the way goes next, even in the '
        'same second', () async {
      await storeTask();
      await team.changeTask(
        taskId: task,
        userId: userId,
        projectId: projectId,
        description: 'First',
      );
      h.api.routes[taskPath(task)] = (_, body) async {
        // `changed_at` is stored to the second: the same value as the first change.
        h.clock.now = h.clock.now.add(const Duration(milliseconds: 300));
        await team.changeTask(
          taskId: task,
          userId: userId,
          projectId: projectId,
          description: 'Second',
        );
        h.api.routes[taskPath(task)] = (_, body) => FakeReply(
          200,
          taskJson(
            task,
            outlet: teamOutlet,
            assignee: member,
            author: userId,
            description: body['description']! as String,
          ),
        );
        return FakeReply(
          200,
          taskJson(
            task,
            outlet: teamOutlet,
            assignee: member,
            author: userId,
            description: 'First',
          ),
        );
      };

      await h.sync.sync();
      expect(
        (await h.db.select(h.db.taskChanges).getSingle()).description,
        'Second',
      );
      await h.sync.sync(manual: true);

      expect(await h.db.select(h.db.taskChanges).get(), isEmpty);
      expect(
        (await h.db.select(h.db.visitTasks).getSingle()).description,
        'Second',
      );
    });
  });

  test('another user signing in: the team goes, tasks to send stay', () async {
    await h.sync.sync();
    await team.setTask(
      id: task,
      userId: userId,
      projectId: projectId,
      assigneeId: member,
      outletId: teamOutlet,
      dueDate: '2026-10-17',
      description: 'Text',
      photoRequired: false,
    );

    await h.db.saveSession(
      const UserRow(id: 'other', name: 'Other', email: 'o@example.test'),
      const ProjectRow(id: projectId, name: 'Demo'),
    );

    expect(await h.db.select(h.db.teamMembers).get(), isEmpty);
    expect(await h.db.select(h.db.taskUploads).get(), hasLength(1));
    expect(await h.state(SyncState.teamStatus), isNull);
  });

  test('pending tasks keep the «update the app» screen away', () {
    const status = SyncStatus(
      requiredAppVersion: '2.0.0',
      installedAppVersion: '1.0.0',
      pendingTasks: 1,
    );
    expect(status.appBlocked, isFalse);
  });

  test('bodies: a date, no nulls', () {
    final row = TaskUploadRow(
      id: task,
      userId: userId,
      projectId: projectId,
      assigneeId: member,
      outletId: teamOutlet,
      dueDate: '2026-10-17',
      description: 'Text',
      photoRequired: false,
      status: TaskUploadStatus.pending,
      createdAt: DateTime.utc(2026),
    );
    expect(taskUploadBody(row)['due_date'], '2026-10-17');
    expect(taskUploadBody(row).containsKey('example_photo_id'), isFalse);
    expect(
      taskEditBody(
        TaskChangeRow(
          taskId: task,
          userId: userId,
          projectId: projectId,
          dueDate: '2026-10-20',
          cancel: false,
          changedAt: DateTime.utc(2026),
        ),
      ),
      {'due_date': '2026-10-20'},
    );
  });
}
