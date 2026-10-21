// Integration tests of task 4.12 on a device or emulator against the API and MinIO in containers
// (integration_test/stack.sh): two phones side by side, the supervisor's and their worker's. A task
// set offline is done in the worker's visit and the supervisor sees it done (S4-1); its due date
// moved and then the task cancelled reach the worker (S4-6); the network breaks around
// `PUT /tasks` and the task still reaches the server once (RFC-1 «Синхронизация вверх»).
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/field_task_test.dart --dart-define-from-file=integration_test/stack.json
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/team.dart';
import 'package:sfa/features/visit/visit_context.dart' show localDate;
import 'package:uuid/uuid.dart';

import 'sync_stack.dart';

const supervisor = String.fromEnvironment('E2E_SUPERVISOR_EMAIL');
const planWorker = String.fromEnvironment('E2E_PLAN_EMAIL');
const planOutletId = String.fromEnvironment('E2E_PLAN_OUTLET_ID');

/// The day [plus] days from now at the outlets of the stand: Europe/Warsaw (stack.sh).
String _day({int plus = 0}) =>
    localDate(DateTime.now().add(Duration(days: plus)), 'Europe/Warsaw');

/// `PUT /tasks/{id}` of the mobile API: a task set on the phone.
bool _taskPut(RequestOptions r) =>
    r.method == 'PUT' && r.path.contains('/tasks/');

/// A test that may wait for [awayFromMidnight]: up to 7 minutes.
const _nearMidnight = Timeout(Duration(minutes: 10));

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Stack lead;
  late Stack worker;
  late Server server;
  late TeamData team;
  late String leadId;
  late String workerId;
  late String projectId;

  setUp(() async {
    expect(
      [supervisor, planWorker, planOutletId],
      everyElement(isNotEmpty),
      reason: 'run with --dart-define-from-file=integration_test/stack.json',
    );
    lead = await Stack.create(email: supervisor);
    worker = await Stack.create(email: planWorker);
    server = await Server.signIn();
    // The supervisor's first pull brings the team: the worker is all of it.
    await lead.sync.sync();
    team = TeamData(lead.db);
    leadId = await lead.userId;
    projectId = await lead.projectId;
    workerId = await worker.userId;
    expect([for (final m in await team.members()) m.id], [workerId]);
  });

  tearDown(() async {
    server.close();
    await worker.dispose();
    await lead.dispose();
  });

  /// The supervisor sets a task for the worker at the plan outlet, offline: it waits in the
  /// outbox of their phone.
  Future<String> setTask({
    required String dueDate,
    required String description,
    bool photoRequired = false,
    String? exampleId,
  }) async {
    final id = const Uuid().v4();
    await team.setTask(
      id: id,
      userId: leadId,
      projectId: projectId,
      assigneeId: workerId,
      outletId: planOutletId,
      dueDate: dueDate,
      description: description,
      photoRequired: photoRequired,
      examplePhotoId: exampleId,
      examplePath: exampleId == null ? null : lead.photoFile(exampleId).path,
    );
    return id;
  }

  Future<SetTask> setTaskOf(String id) async =>
      (await team.watchSetTasks(leadId).first).singleWhere((t) => t.id == id);

  Future<TaskRow?> taskOn(Stack phone, String id) => (phone.db.select(
    phone.db.visitTasks,
  )..where((t) => t.id.equals(id))).getSingleOrNull();

  /// Open tasks of the worker at the plan outlet, as the outlet card marks them.
  Future<int> openAtOutlet() async =>
      (await FieldData(
        worker.db,
      ).watchOpenTasks(workerId).first)[planOutletId]?.length ??
      0;

  test('S4-1: a task set offline is done in the visit; the supervisor sees it '
      'done', () async {
    await awayFromMidnight();
    final today = _day();
    // Offline: the task and its example wait on the supervisor's phone.
    lead.api.rule = (_) => Break.request;
    lead.storage.rule = (_) => Break.request;
    final exampleId = const Uuid().v4();
    final taskId = await setTask(
      dueDate: today,
      description: 'Photograph the new display (integration)',
      photoRequired: true,
      exampleId: exampleId,
    );
    await lead.sync.sync();
    expect((await setTaskOf(taskId)).state, SetTaskState.notSent);
    expect(await lead.outboxSize(), 1);

    // Back online: the task, then its example.
    lead.api.rule = null;
    lead.storage.rule = null;
    await lead.sync.sync(manual: true);
    expect(await lead.outboxSize(), 0);
    var card = await server.task(projectId, taskId);
    expect(card['status'], 'open');
    expect(card['example_photo_url'], isNotNull);

    // The worker's pull brings the task with its example; the visit shows both.
    await worker.sync.sync();
    final example = (await taskOn(worker, taskId))!.examplePath;
    expect(example, isNotNull);
    // The bytes Stack.photoFile wrote on the supervisor's phone.
    expect(
      File(example!).readAsBytesSync(),
      List.generate(30000, (i) => i % 251),
    );
    expect(await openAtOutlet(), greaterThanOrEqualTo(1));
    final visitId = await worker.startVisit(
      at: DateTime.now(),
      outlet: planOutletId,
      template: 'plan_visit',
    );
    final content = (await FieldData(worker.db).watchVisit(visitId).first)!;
    final shown = content.tasks.singleWhere((t) => t.task.id == taskId);
    expect(
      (shown.task.description, shown.task.examplePath),
      ('Photograph the new display (integration)', example),
    );

    final photoId = const Uuid().v4();
    await worker.visits.attachTaskPhoto(
      id: photoId,
      visitId: visitId,
      taskId: taskId,
      filePath: worker.photoFile(photoId).path,
      takenAt: DateTime.now(),
    );
    expect(
      await worker.visits.setTaskDone(visitId, taskId, done: true),
      isTrue,
    );
    await worker.visits.saveTaskComment(visitId, taskId, 'Display is up');
    await worker.visits.saveAnswer(visitId, 'plan_ok', true);
    await worker.visits.complete(visitId, finishedAt: DateTime.now());
    await worker.sync.sync();
    expect((await worker.visit(visitId)).status, VisitStatus.accepted);
    expect((await worker.photo(photoId)).status, PhotoStatus.uploaded);

    // The supervisor's next pull: done. The admin card has the visit, comment and photo.
    await lead.sync.sync();
    expect((await taskOn(lead, taskId))!.status, TaskStatus.done);
    expect((await setTaskOf(taskId)).state, SetTaskState.done);
    card = await server.task(projectId, taskId);
    expect((card['status'], card['done_visit_id']), ('done', visitId));
    final result = (card['results'] as List).single as Map;
    expect(
      (result['visit_id'], result['done'], result['comment']),
      (visitId, true, 'Display is up'),
    );
    expect(
      [for (final p in result['photos'] as List) (p as Map)['id']],
      [photoId],
    );
  }, timeout: _nearMidnight);

  test(
    'S4-6: the moved due date and then the cancel reach the worker',
    () async {
      final today = _day();
      final taskId = await setTask(
        dueDate: today,
        description: 'Check the promo stand (integration)',
      );
      await lead.sync.sync();
      await worker.sync.sync();
      expect((await taskOn(worker, taskId))!.dueDate, today);

      final tomorrow = _day(plus: 1);
      await team.changeTask(
        taskId: taskId,
        userId: leadId,
        projectId: projectId,
        dueDate: tomorrow,
      );
      await lead.sync.sync();
      expect((await server.task(projectId, taskId))['due_date'], tomorrow);
      await worker.sync.sync();
      final moved = (await taskOn(worker, taskId))!;
      expect((moved.dueDate, moved.status), (tomorrow, TaskStatus.open));
      final before = await openAtOutlet();
      expect(before, greaterThanOrEqualTo(1));

      await team.changeTask(
        taskId: taskId,
        userId: leadId,
        projectId: projectId,
        cancel: true,
      );
      await lead.sync.sync();
      expect((await server.task(projectId, taskId))['status'], 'cancelled');
      expect((await setTaskOf(taskId)).state, SetTaskState.cancelled);
      await worker.sync.sync();
      expect((await taskOn(worker, taskId))!.status, TaskStatus.cancelled);
      expect(await openAtOutlet(), before - 1);
      // A visit started now does not show it.
      final visitId = await worker.startVisit(
        at: DateTime.now(),
        outlet: planOutletId,
        template: 'plan_visit',
      );
      final content = (await FieldData(worker.db).watchVisit(visitId).first)!;
      expect([
        for (final t in content.tasks) t.task.id,
      ], isNot(contains(taskId)));
    },
  );

  group('the network breaks at PUT /tasks', () {
    /// The task is on the server once, open, and the phone keeps nothing of it to send; the
    /// worker gets it.
    Future<void> expectDelivered(Stack phone, String taskId) async {
      expect(await phone.outboxSize(), 0);
      expect((await setTaskOf(taskId)).state, SetTaskState.open);
      final card = await server.task(projectId, taskId);
      expect((card['status'], (card['author'] as Map)['id']), ('open', leadId));
      await worker.sync.sync();
      expect((await taskOn(worker, taskId))!.status, TaskStatus.open);
      // Leaves nothing open for the visits of the other tests.
      await team.changeTask(
        taskId: taskId,
        userId: leadId,
        projectId: projectId,
        cancel: true,
      );
      await lead.sync.sync();
      expect((await server.task(projectId, taskId))['status'], 'cancelled');
    }

    for (final fault in Break.values) {
      test('${fault.name}: the next session sends it once', () async {
        final taskId = await setTask(
          dueDate: _day(plus: 1),
          description: 'Count the facings (integration, ${fault.name})',
        );
        lead.api.rule = (r) => _taskPut(r) ? fault : null;
        await lead.sync.sync();
        expect(await lead.outboxSize(), 1);
        expect((await setTaskOf(taskId)).state, SetTaskState.notSent);

        lead.api.rule = null;
        lead.api.log.clear();
        await lead.sync.sync(manual: true);
        expect(
          [
            for (final line in lead.api.log)
              if (line.startsWith('PUT ')) line,
          ],
          ['PUT /api/mobile/v1/projects/$projectId/tasks/$taskId'],
        );
        await lead.sync.sync();
        await expectDelivered(lead, taskId);
      });
    }

    test('the app is killed after the server took it; once after the '
        'start', () async {
      final taskId = await setTask(
        dueDate: _day(plus: 1),
        description: 'Count the facings (integration, killed)',
      );
      lead = await lead.killDuringSession(
        lead.api,
        (r) => _taskPut(r) ? Break.answer : null,
      );
      team = TeamData(lead.db);
      expect(await lead.outboxSize(), 1);
      await lead.sync.sync(manual: true);
      await lead.sync.sync();
      await expectDelivered(lead, taskId);
    });
  });
}
