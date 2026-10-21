// Integration test of task 4.10 on a device or emulator against the API and MinIO in containers
// (integration_test/stack.sh): a task set in the admin comes with the pull, its result and photo
// go with the finished visit, and the server closes the task by that visit (S4-1, ADR-0055).
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/task_test.dart --dart-define-from-file=integration_test/stack.json
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/features/visit/visit_context.dart' show localDate;
import 'package:uuid/uuid.dart';

import 'sync_stack.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Stack stack;
  late Server server;

  setUp(() async {
    stack = await Stack.create();
    server = await Server.signIn();
  });

  tearDown(() async {
    server.close();
    await stack.dispose();
  });

  test('S4-1: the task result reaches the server with the visit and closes '
      'the task', () async {
    final (user, project) = (await stack.db.loadSession())!;
    final taskId = await server.createTask(
      project.id,
      assigneeId: user.id,
      outletId: outletId,
      dueDate: localDate(DateTime.now(), 'Europe/Warsaw'),
      description: 'Photograph the new display (integration)',
      photoRequired: true,
    );

    await stack.sync.sync();
    final visitId = await stack.startVisit(at: DateTime.now());
    final content = (await FieldData(stack.db).watchVisit(visitId).first)!;
    expect([for (final t in content.tasks) t.task.id], contains(taskId));

    // «Done» waits for the photo the task needs.
    expect(
      await stack.visits.setTaskDone(visitId, taskId, done: true),
      isFalse,
    );
    final photoId = const Uuid().v4();
    await stack.visits.attachTaskPhoto(
      id: photoId,
      visitId: visitId,
      taskId: taskId,
      filePath: stack.photoFile(photoId).path,
      takenAt: DateTime.now(),
    );
    expect(await stack.visits.setTaskDone(visitId, taskId, done: true), isTrue);
    await stack.visits.saveTaskComment(visitId, taskId, 'Display is up');
    // The required blocks of slice1_visit.
    for (final question in ['shelf_photo_before', 'shelf_photo_after']) {
      await stack.takePhoto(visitId, question);
    }
    await stack.visits.saveAnswer(visitId, 'display_ok', true);
    await stack.visits.complete(visitId, finishedAt: DateTime.now());

    await stack.sync.sync();

    expect((await stack.visit(visitId)).status, VisitStatus.accepted);
    expect((await stack.photo(photoId)).status, PhotoStatus.uploaded);
    final task = await server.task(project.id, taskId);
    expect(task['status'], 'done');
    expect(task['done_visit_id'], visitId);
    // The next pull brings the closed task.
    await stack.sync.sync();
    final row = await (stack.db.select(
      stack.db.visitTasks,
    )..where((t) => t.id.equals(taskId))).getSingle();
    expect(row.status, TaskStatus.done);
  });
}
