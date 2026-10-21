import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/team.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/team.dart';

/// Task 4.11 (RFC-4 «Режим супервайзера», ADR-0059): the team, its plan and the tasks set on the
/// phone, as the screens read them.
void main() {
  late Directory dir;
  late AppDatabase db;
  late TeamData team;
  var now = DateTime.utc(2026, 10, 18, 12, 40);

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_team_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c6' * 32);
    await seedField(db);
    now = DateTime.utc(2026, 10, 18, 12, 40);
    team = TeamData(db, clock: () => now);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  group('«long ago» (RFC-4, Г9)', () {
    test('counts only 08:00–20:00 of each day', () {
      expect(
        workingTimeBetween(
          DateTime(2026, 10, 18, 7),
          DateTime(2026, 10, 18, 9),
        ),
        const Duration(hours: 1),
      );
      expect(
        workingTimeBetween(
          DateTime(2026, 10, 17, 19),
          DateTime(2026, 10, 18, 9),
        ),
        const Duration(hours: 2),
      );
      expect(
        workingTimeBetween(
          DateTime(2026, 10, 18, 21),
          DateTime(2026, 10, 18, 9),
        ),
        Duration.zero,
      );
    });

    test('more than 4 working hours, or never', () {
      final morning = DateTime(2026, 10, 18, 9);
      // Last evening and the night do not count: an hour of the working day.
      expect(staleSync(DateTime(2026, 10, 17, 19), morning), isFalse);
      expect(
        staleSync(DateTime(2026, 10, 18, 13), DateTime(2026, 10, 18, 17)),
        isFalse,
      );
      expect(
        staleSync(DateTime(2026, 10, 18, 12, 59), DateTime(2026, 10, 18, 17)),
        isTrue,
      );
      expect(staleSync(null, morning), isTrue);
    });
  });

  test('the team by name with the counts of team_status; members not on the '
      'phone are skipped', () async {
    expect(await team.watchSupervisor().first, isFalse);
    expect(await team.watchTeam().first, isNull);
    await seedTeam(db);

    expect(await team.watchSupervisor().first, isTrue);
    expect(await team.isSupervisor(), isTrue);
    final view = (await team.watchTeam().first)!;
    expect(view.computedAt, DateTime.utc(2026, 10, 18, 12, 32));
    expect([for (final m in view.members) m.name], ['Anna', 'Boris']);
    final anna = view.members.first;
    expect((anna.planned, anna.plannedDone, anna.outsideGeofence), (8, 3, 1));
    expect(anna.lastVisit!.outletId, teamOutletId);

    await (db.delete(db.teamMembers)..where((m) => m.id.equals(memberId))).go();
    expect(
      [for (final m in (await team.watchTeam().first)!.members) m.name],
      ['Boris'],
    );
  });

  test('a member\'s plan in order; «My day» and the outlet card read only the '
      'user\'s own (ADR-0059 p. 3)', () async {
    await seedTeam(db);
    final plan = await team
        .watchPlanOf(memberId, fromDate: '2026-10-17', toDate: '2026-10-19')
        .first;
    expect([for (final s in plan) s.outlet.id], [teamOutletId, outletA]);

    final data = FieldData(db);
    final rows = await data
        .watchDayRows(
          userId,
          projectId,
          DateTime(2026, 10, 16),
          fromDate: '2026-10-17',
          toDate: '2026-10-19',
        )
        .first;
    expect([for (final (p, _) in rows.plans) p.id], ['plan-me']);
    expect((await data.planAt(userId, outletA, '2026-10-18'))!.id, 'plan-me');
    expect(await data.planAt(userId, teamOutletId, '2026-10-18'), isNull);
    expect(
      [for (final o in await data.watchOutlets(own: false).first) o.id],
      [teamOutletId],
    );
    expect(await data.watchOutlets(own: true).first, hasLength(2));
  });

  test('the default assignee: who plans the outlet that day, the user first; '
      'outlets of a task: the assignee\'s planned first', () async {
    await seedTeam(db);
    expect(await team.plannedAt(teamOutletId, '2026-10-18', userId), memberId);
    expect(await team.plannedAt(outletA, '2026-10-18', userId), userId);
    expect(await team.plannedAt(outletB, '2026-10-18', userId), isNull);

    final outlets = await team.outletsFor(memberId, '2026-10-18');
    expect({for (final o in outlets.take(2)) o.id}, {teamOutletId, outletA});
    expect(outlets.last.id, outletB);
    expect(await team.outletsFor(null, '2026-10-18'), hasLength(3));
  });

  group('tasks (ADR-0059 p. 4–5)', () {
    Future<void> serverTask(
      String id, {
      String assignee = memberId,
      String author = userId,
      TaskStatus status = TaskStatus.open,
      DateTime? expiresAt,
    }) => db
        .into(db.visitTasks)
        .insert(
          VisitTasksCompanion.insert(
            id: id,
            assigneeId: assignee,
            authorId: author,
            outletId: teamOutletId,
            dueDate: '2026-10-18',
            expiresAt: expiresAt ?? DateTime.utc(2026, 10, 18, 22),
            description: 'Task $id',
            photoRequired: false,
            status: status,
            examplePhotoUploaded: false,
          ),
        );

    test(
      'setTask: the body and its outbox entry; a blank text is refused',
      () async {
        await seedTeam(db);
        await team.setTask(
          id: 'new',
          userId: userId,
          projectId: projectId,
          assigneeId: memberId,
          outletId: teamOutletId,
          dueDate: '2026-10-19',
          description: ' Check the price tags ',
          photoRequired: true,
          examplePhotoId: 'photo',
        );
        final row = await db.select(db.taskUploads).getSingle();
        expect(row.description, 'Check the price tags');
        // No file, no example.
        expect(row.examplePhotoId, isNull);
        expect((await db.select(db.outbox).getSingle()).kind, OutboxKind.task);
        await expectLater(
          team.setTask(
            id: 'blank',
            userId: userId,
            projectId: projectId,
            assigneeId: memberId,
            outletId: teamOutletId,
            dueDate: '2026-10-19',
            description: '   ',
            photoRequired: false,
          ),
          throwsArgumentError,
        );
        await expectLater(
          team.changeTask(
            taskId: 'new',
            userId: userId,
            projectId: projectId,
            description: 'x' * (maxTaskDescription + 1),
          ),
          throwsArgumentError,
        );
      },
    );

    test('states and who may change: set by the user, in the team, set to the '
        'user from above, expired, done', () async {
      await seedTeam(db);
      await serverTask('a-open');
      await serverTask('b-expired', expiresAt: DateTime.utc(2026, 10, 18, 12));
      await serverTask('c-done', status: TaskStatus.done);
      await serverTask('d-team', author: 'someone-above');
      await serverTask('e-mine', assignee: userId, author: 'my-boss');
      await serverTask('f-other', assignee: 'not-in-team', author: 'x');
      await team.setTask(
        id: 'g-new',
        userId: userId,
        projectId: projectId,
        assigneeId: otherMemberId,
        outletId: 'gone',
        dueDate: '2026-10-20',
        description: 'Not sent',
        photoRequired: false,
      );

      final tasks = {
        for (final t in await team.watchSetTasks(userId).first) t.id: t,
      };
      // Not in the team, and set to the user from above (it is in their visits): not listed.
      expect(tasks.keys, isNot(contains('f-other')));
      expect(tasks.keys, isNot(contains('e-mine')));
      expect(tasks['a-open']!.state, SetTaskState.open);
      expect(tasks['a-open']!.canChange, isTrue);
      expect(tasks['a-open']!.assigneeName, 'Anna');
      expect(tasks['a-open']!.outletName, 'Team Shop');
      expect(tasks['b-expired']!.state, SetTaskState.expired);
      expect(tasks['b-expired']!.canChange, isTrue);
      expect(tasks['c-done']!.state, SetTaskState.done);
      expect(tasks['c-done']!.canChange, isFalse);
      expect(tasks['d-team']!.canChange, isTrue);
      expect(tasks['g-new']!.state, SetTaskState.notSent);
      expect(tasks['g-new']!.outletName, isNull);
      expect(tasks['g-new']!.assigneeName, 'Boris');
      // Open and not sent first by due date, then the rest, latest due first.
      expect(tasks.keys.take(3).toSet(), {'a-open', 'd-team', 'g-new'});
      expect(tasks.keys.last, isNot('a-open'));
    });

    test('a change shows at once and merges; a cancel sticks', () async {
      await seedTeam(db);
      await serverTask('a');
      await team.changeTask(
        taskId: 'a',
        userId: userId,
        projectId: projectId,
        dueDate: '2026-10-17',
      );
      var shown = (await team.watchSetTasks(userId).first).single;
      expect(shown.dueDate, '2026-10-17');
      // A due date moved before today: expired on the phone at once.
      expect(shown.state, SetTaskState.expired);
      expect(shown.changePending, isTrue);

      await team.changeTask(
        taskId: 'a',
        userId: userId,
        projectId: projectId,
        cancel: true,
      );
      await team.changeTask(
        taskId: 'a',
        userId: userId,
        projectId: projectId,
        description: 'Later text',
      );
      final change = await db.select(db.taskChanges).getSingle();
      expect(
        (change.dueDate, change.cancel, change.description),
        ('2026-10-17', true, 'Later text'),
      );
      expect(await db.select(db.outbox).get(), hasLength(1));
      shown = (await team.watchSetTasks(userId).first).single;
      expect(shown.state, SetTaskState.cancelled);
      expect(shown.canChange, isFalse);
    });

    test('a task set and cancelled before it was sent', () async {
      await seedTeam(db);
      await team.setTask(
        id: 'n',
        userId: userId,
        projectId: projectId,
        assigneeId: memberId,
        outletId: teamOutletId,
        dueDate: '2026-10-20',
        description: 'Text',
        photoRequired: false,
        examplePhotoId: 'p',
        examplePath: '/x.jpg',
      );
      expect(
        (await team.watchSetTasks(userId).first).single.examplePath,
        '/x.jpg',
      );
      await team.changeTask(
        taskId: 'n',
        userId: userId,
        projectId: projectId,
        cancel: true,
      );
      final shown = (await team.watchSetTasks(userId).first).single;
      expect(shown.state, SetTaskState.cancelled);
      expect(shown.canChange, isFalse);
      await (db.update(db.taskUploads)).write(
        TaskUploadsCompanion(
          status: const Value(TaskUploadStatus.rejected),
          rejection: const Value('invalid_outlet'),
        ),
      );
      expect(
        (await team.watchSetTasks(userId).first).single.state,
        SetTaskState.rejected,
      );
    });
  });
}
