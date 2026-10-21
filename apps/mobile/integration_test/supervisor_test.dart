// Integration test of task 4.11 on a device or emulator against the API and MinIO in containers
// (integration_test/stack.sh): a supervisor's phone gets the team with the pull, a task set offline
// with an example photo reaches the server through the outbox, and so do its change and its cancel
// (RFC-4 «Режим супервайзера», ADR-0059).
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/supervisor_test.dart --dart-define-from-file=integration_test/stack.json
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/team.dart';
import 'package:sfa/features/visit/visit_context.dart' show localDate;
import 'package:uuid/uuid.dart';

import 'sync_stack.dart';

const supervisor = String.fromEnvironment('E2E_SUPERVISOR_EMAIL');
const planOutletId = String.fromEnvironment('E2E_PLAN_OUTLET_ID');

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Stack stack;
  late Server server;

  setUp(() async {
    expect(
      [supervisor, planOutletId],
      everyElement(isNotEmpty),
      reason: 'run with --dart-define-from-file=integration_test/stack.json',
    );
    stack = await Stack.create(email: supervisor);
    server = await Server.signIn();
  });

  tearDown(() async {
    server.close();
    await stack.dispose();
  });

  test('a task from the outbox reaches the server; its change and cancel '
      'too', () async {
    await stack.sync.sync();
    final team = TeamData(stack.db);
    expect(await team.isSupervisor(), isTrue);
    final member = (await team.members()).single;
    expect(member.name, 'Plan Worker');
    final outlet = await (stack.db.select(
      stack.db.outlets,
    )..where((o) => o.id.equals(planOutletId))).getSingle();
    expect(outlet.own, isFalse);

    // Offline: the task and its example wait in the outbox.
    final (user, project) = (await stack.db.loadSession())!;
    final taskId = const Uuid().v4();
    final photoId = const Uuid().v4();
    final example = stack.photoFile(photoId);
    final today = localDate(DateTime.now(), 'Europe/Warsaw');
    await team.setTask(
      id: taskId,
      userId: user.id,
      projectId: project.id,
      assigneeId: member.id,
      outletId: planOutletId,
      dueDate: today,
      description: 'Check the price tags (integration)',
      photoRequired: true,
      examplePhotoId: photoId,
      examplePath: example.path,
    );
    expect(await stack.outboxSize(), 1);

    await stack.sync.sync();
    var task = await server.task(project.id, taskId);
    expect(
      (task['status'], task['due_date'], task['photo_required']),
      ('open', today, true),
    );
    expect((task['assignee'] as Map)['id'], member.id);
    expect((task['author'] as Map)['id'], user.id);
    expect(task['has_example_photo'], isTrue);
    expect(await stack.outboxSize(), 0);
    expect(await stack.db.select(stack.db.taskUploads).get(), isEmpty);

    await team.changeTask(
      taskId: taskId,
      userId: user.id,
      projectId: project.id,
      description: 'Check the price tags and the shelf (integration)',
    );
    await stack.sync.sync();
    task = await server.task(project.id, taskId);
    expect(
      task['description'],
      'Check the price tags and the shelf (integration)',
    );

    await team.changeTask(
      taskId: taskId,
      userId: user.id,
      projectId: project.id,
      cancel: true,
    );
    await stack.sync.sync();
    expect((await server.task(project.id, taskId))['status'], 'cancelled');
    final row = await (stack.db.select(
      stack.db.visitTasks,
    )..where((t) => t.id.equals(taskId))).getSingle();
    expect(row.status, TaskStatus.cancelled);
    expect(await stack.db.select(stack.db.taskChanges).get(), isEmpty);
  });
}
