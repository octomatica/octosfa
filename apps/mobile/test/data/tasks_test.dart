import 'dart:io';

import 'package:drift/drift.dart' show Value;

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/tasks.dart';
import 'package:sfa/data/visits.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/tasks.dart';

/// Task 4.10 (В2, Г10, ADR-0058): the state of a task on the phone, «Done» needs a photo when the
/// task does, which tasks a visit shows and the marks of outlets.
void main() {
  late Directory dir;
  late AppDatabase db;
  late VisitStore visits;
  late FieldData data;
  final now = DateTime.utc(2026, 10, 18, 9);

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_tasks_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'd4' * 32);
    visits = VisitStore(db, clock: () => now);
    data = FieldData(db);
    await seedField(db);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> draft(
    String id, {
    String outlet = outletA,
    DateTime? startedAt,
    String user = userId,
  }) => visits.createDraft(
    id: id,
    userId: user,
    projectId: projectId,
    outletId: outlet,
    configVersion: 1,
    templateKey: 'slice1_visit',
    startedAt: startedAt ?? now,
  );

  Map<String, List<DateTime>> utc(Map<String, List<DateTime>> byOutlet) => {
    for (final MapEntry(:key, :value) in byOutlet.entries)
      key: [for (final d in value) d.toUtc()],
  };

  Future<List<TaskResultRow>> results() => db.select(db.taskResults).get();

  Future<List<String>> shown(String visitId) async => [
    for (final t in (await data.watchVisit(visitId).first)!.tasks) t.task.id,
  ];

  File shot(String name) =>
      File('${dir.path}/$name.jpg')..writeAsBytesSync(testJpeg());

  Future<void> taskPhoto(String visitId, String taskId, String id) =>
      visits.attachTaskPhoto(
        id: id,
        visitId: visitId,
        taskId: taskId,
        filePath: shot(id).path,
        takenAt: now,
      );

  group('taskState (Г10, ADR-0054 p. 4)', () {
    Future<TaskRow> task(TaskStatus status) async {
      await insertTask(db, 't-$status', outlet: outletA, status: status);
      return (db.select(
        db.visitTasks,
      )..where((t) => t.id.equals('t-$status'))).getSingle();
    }

    test('open until the end of its due day, expired from then on', () async {
      final open = await task(TaskStatus.open);
      expect(
        taskState(open, open.expiresAt.subtract(const Duration(seconds: 1))),
        TaskState.open,
      );
      expect(taskState(open, open.expiresAt), TaskState.expired);
    });

    test('done by a finished visit on the phone before the server knows, also '
        'after the due day', () async {
      final open = await task(TaskStatus.open);
      expect(taskState(open, now, doneHere: true), TaskState.done);
      expect(taskState(open, open.expiresAt, doneHere: true), TaskState.done);
    });

    test('done and cancelled as the server says; cancelled wins over a local '
        'result', () async {
      expect(taskState(await task(TaskStatus.done), now), TaskState.done);
      final cancelled = await task(TaskStatus.cancelled);
      expect(taskState(cancelled, now, doneHere: true), TaskState.cancelled);
    });

    test('canMarkDone: a task that needs a photo only with one', () {
      expect(canMarkDone(photoRequired: false, photos: 0), isTrue);
      expect(canMarkDone(photoRequired: true, photos: 0), isFalse);
      expect(canMarkDone(photoRequired: true, photos: 1), isTrue);
    });
  });

  group('results in a draft (В2, ADR-0055 p. 2)', () {
    setUp(() async {
      await insertTask(db, 't1', outlet: outletA, photoRequired: true);
      await insertTask(db, 't2', outlet: outletA);
      await draft('v1');
    });

    test('«Done» of a task that needs a photo is refused without one and '
        'accepted with it', () async {
      expect(await visits.setTaskDone('v1', 't1', done: true), isFalse);
      expect(await results(), isEmpty);

      await taskPhoto('v1', 't1', 'ph1');
      // The photo alone makes a result that is not done: a task photo needs one (ADR-0055).
      expect(
        [for (final r in await results()) (r.taskId, r.done)],
        [('t1', false)],
      );
      expect(await visits.setTaskDone('v1', 't1', done: true), isTrue);
      expect((await results()).single.done, isTrue);
    });

    test('removing the last photo of a done task that needs one makes it not '
        'done; the comment stays', () async {
      await taskPhoto('v1', 't1', 'ph1');
      await taskPhoto('v1', 't1', 'ph2');
      await visits.setTaskDone('v1', 't1', done: true);
      await visits.saveTaskComment('v1', 't1', 'New display is up');

      await visits.detachPhoto('v1', 'ph1');
      expect((await results()).single.done, isTrue);
      final file = await visits.detachPhoto('v1', 'ph2');
      expect(file, endsWith('ph2.jpg'));
      final result = (await results()).single;
      expect(result.done, isFalse);
      expect(result.comment, 'New display is up');
    });

    test(
      'a result that says nothing goes: not done, no comment, no photo',
      () async {
        await visits.setTaskDone('v1', 't2', done: true);
        await visits.saveTaskComment('v1', 't2', 'Done before noon');
        await visits.setTaskDone('v1', 't2', done: false);
        expect((await results()).single.comment, 'Done before noon');
        await visits.saveTaskComment('v1', 't2', '  ');
        expect(await results(), isEmpty);

        await taskPhoto('v1', 't2', 'ph1');
        await visits.detachPhoto('v1', 'ph1');
        expect(await results(), isEmpty);
      },
    );

    test(
      'at most three photos of a task, from the camera, without a question',
      () async {
        for (var i = 0; i < maxTaskPhotos; i++) {
          await taskPhoto('v1', 't2', 'ph$i');
        }
        await expectLater(taskPhoto('v1', 't2', 'ph9'), throwsStateError);
        final photos = await db.select(db.photos).get();
        expect(photos, hasLength(maxTaskPhotos));
        expect(photos.map((p) => (p.taskId, p.questionKey, p.source)).toSet(), {
          ('t2', null, 'camera'),
        });
      },
    );

    test('a visit that is not a draft takes no result', () async {
      await visits.complete('v1', finishedAt: now);
      await expectLater(
        visits.setTaskDone('v1', 't2', done: true),
        throwsStateError,
      );
      await expectLater(
        visits.saveTaskComment('v1', 't2', 'late'),
        throwsStateError,
      );
    });

    test('finishing queues task photos with the visit; cancelling deletes the '
        'results and the photos', () async {
      await taskPhoto('v1', 't2', 'ph1');
      await visits.setTaskDone('v1', 't2', done: true);
      await visits.complete('v1', finishedAt: now);
      expect(
        {
          for (final o in await db.select(db.outbox).get())
            (o.kind, o.entityId),
        },
        {(OutboxKind.visit, 'v1'), (OutboxKind.photo, 'ph1')},
      );

      await draft('v2');
      await taskPhoto('v2', 't1', 'ph2');
      final files = await visits.cancel(
        'v2',
        reason: 'outlet_closed',
        cancelledAt: now,
      );
      expect(files.single, endsWith('ph2.jpg'));
      expect([for (final r in await results()) r.visitId], ['v1']);
    });
  });

  group('tasks a visit shows (Г10, ADR-0058 p. 4)', () {
    test('a draft: the open tasks of its author at its outlet, in any '
        'template, by due date', () async {
      await insertTask(
        db,
        't-late',
        outlet: outletA,
        due: '2026-10-20',
        expiresAt: DateTime.utc(2026, 10, 20, 22),
      );
      await insertTask(db, 't-today', outlet: outletA);
      await insertTask(db, 't-other-outlet', outlet: outletB);
      await insertTask(
        db,
        't-colleague',
        outlet: outletA,
        assignee: supervisorId,
      );
      await insertTask(db, 't-done', outlet: outletA, status: TaskStatus.done);
      await insertTask(
        db,
        't-cancelled',
        outlet: outletA,
        status: TaskStatus.cancelled,
      );
      // Expired before the visit started: the server would not close it either.
      await insertTask(
        db,
        't-expired',
        outlet: outletA,
        expiresAt: now.subtract(const Duration(minutes: 1)),
      );
      await draft('v1');

      expect(await shown('v1'), ['t-today', 't-late']);
    });

    test('a task expiring during the visit stays: it started before the end '
        'of the due day', () async {
      await insertTask(
        db,
        't1',
        outlet: outletA,
        expiresAt: now.add(const Duration(minutes: 5)),
      );
      await draft('v1');
      expect(await shown('v1'), ['t1']);
    });

    test('a task done by another visit finished on the phone is not shown '
        'again; one of a rejected visit is', () async {
      await insertTask(db, 't1', outlet: outletA);
      await draft('v1');
      await visits.setTaskDone('v1', 't1', done: true);
      await visits.complete('v1', finishedAt: now);
      await draft('v2', startedAt: now.add(const Duration(minutes: 30)));
      expect(await shown('v2'), isEmpty);

      await (db.update(db.visits)..where((v) => v.id.equals('v1'))).write(
        const VisitsCompanion(status: Value(VisitStatus.rejected)),
      );
      expect(await shown('v2'), ['t1']);
    });

    test('a finished visit shows the tasks it has a result of, whatever their '
        'state now', () async {
      await insertTask(db, 't1', outlet: outletA);
      await insertTask(db, 't2', outlet: outletA);
      await draft('v1');
      await visits.saveTaskComment('v1', 't1', 'No access to the shelf');
      await visits.complete('v1', finishedAt: now);
      await (db.update(db.visitTasks)..where((t) => t.id.equals('t1'))).write(
        const VisitTasksCompanion(status: Value(TaskStatus.cancelled)),
      );

      final content = (await data.watchVisit('v1').first)!;
      expect([for (final t in content.tasks) t.task.id], ['t1']);
      expect(content.tasks.single.done, isFalse);
      expect(content.tasks.single.comment, 'No access to the shelf');
    });

    test('task photos are with their task, not with the questions', () async {
      await insertTask(db, 't1', outlet: outletA);
      await draft('v1');
      await taskPhoto('v1', 't1', 'ph1');
      await visits.attachPhoto(
        id: 'ph2',
        visitId: 'v1',
        questionKey: 'shelf_photo_before',
        filePath: shot('ph2').path,
        takenAt: now,
      );

      final content = (await data.watchVisit('v1').first)!;
      expect(content.photos.keys, ['shelf_photo_before']);
      expect([for (final p in content.tasks.single.photos) p.id], ['ph1']);
    });
  });

  test('open tasks by outlet for the marks: the worker\'s, open, not done by a '
      'finished visit', () async {
    final later = DateTime.utc(2026, 10, 19, 22);
    await insertTask(db, 't1', outlet: outletA);
    await insertTask(db, 't2', outlet: outletA, expiresAt: later);
    await insertTask(db, 't3', outlet: outletB);
    await insertTask(db, 't4', outlet: outletB, status: TaskStatus.cancelled);
    await insertTask(db, 't5', outlet: outletB, assignee: supervisorId);
    await draft('v1', outlet: outletB);
    await visits.setTaskDone('v1', 't3', done: true);

    // A draft does not close a task yet.
    expect(utc(await data.watchOpenTasks(userId).first), {
      outletA: [DateTime.utc(2026, 10, 18, 22), later],
      outletB: [DateTime.utc(2026, 10, 18, 22)],
    });
    await visits.complete('v1', finishedAt: now);
    expect(utc(await data.watchOpenTasks(userId).first), {
      outletA: [DateTime.utc(2026, 10, 18, 22), later],
    });
  });

  test('another user signing in: the tasks of the previous one go with their '
      'example photos', () async {
    final example = File('${dir.path}/example.jpg')..writeAsBytesSync([1, 2]);
    await insertTask(
      db,
      't1',
      outlet: outletA,
      examplePhotoId: 'e1',
      examplePath: example.path,
    );
    await db.saveSession(
      const UserRow(id: 'other', name: 'Other', email: 'o@example.test'),
      const ProjectRow(id: projectId, name: 'Demo Merch'),
    );
    expect(await db.select(db.visitTasks).get(), isEmpty);
    expect(example.existsSync(), isFalse);
  });

  test('a wipe deletes the example photos too', () async {
    final example = File('${dir.path}/example.jpg')..writeAsBytesSync([1, 2]);
    await insertTask(
      db,
      't1',
      outlet: outletA,
      examplePhotoId: 'e1',
      examplePath: example.path,
    );
    expect(await db.wipe(), contains(example.path));
  });
}
