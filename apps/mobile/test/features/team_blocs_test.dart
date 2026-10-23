import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/team.dart';
import 'package:sfa/features/team/task_form_bloc.dart';
import 'package:sfa/features/team/team_bloc.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/team.dart';

/// Task 4.11: the BLoCs of the «Team» tab and of the task form (RFC-4 «Режим супервайзера»).
void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeCamera camera;
  late FieldWork work;
  const session = Session(
    user: UserRow(id: userId, name: 'Supervisor', email: 's@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_team_blocs_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c6' * 32);
    await seedField(db);
    await seedTeam(db);
    camera = FakeCamera(dir);
    work = fieldWork(
      db,
      dir,
      camera: camera,
      team: true,
      clock: () => DateTime.utc(2026, 10, 18, 12, 40),
    );
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<String> shot() async => (await camera.open()).takePicture();

  group('TeamBloc', () {
    test('follows the team and the tasks set', () async {
      final bloc = TeamBloc(work.team!, userId)..add(const TeamOpened());
      final loaded = await bloc.stream
          .firstWhere((s) => s.team != null)
          .timeout(const Duration(seconds: 5));
      expect([for (final m in loaded.team!.members) m.name], ['Anna', 'Boris']);
      expect(loaded.tasks, isEmpty);

      await work.team!.setTask(
        id: 't1',
        userId: userId,
        projectId: projectId,
        assigneeId: memberId,
        outletId: teamOutletId,
        dueDate: '2026-10-18',
        description: 'Check the display',
        photoRequired: false,
      );
      final withTask = await bloc.stream
          .firstWhere((s) => s.tasks.isNotEmpty)
          .timeout(const Duration(seconds: 5));
      expect(withTask.tasks.single.state, SetTaskState.notSent);
      expect(withTask.team, isNotNull);
      await bloc.close();
    });
  });

  group('TaskFormBloc', () {
    Future<TaskFormState> settle(
      TaskFormBloc bloc,
      bool Function(TaskFormState) done,
    ) => done(bloc.state)
        ? Future.value(bloc.state)
        : bloc.stream.firstWhere(done).timeout(const Duration(seconds: 5));

    test('a new task with an example photo goes to the outbox', () async {
      final bloc = TaskFormBloc.create(
        work,
        session,
        outletId: teamOutletId,
        dueDate: '2026-10-18',
      );
      bloc
        ..add(const TaskFormSubmitted())
        ..add(const TaskAssigneeChosen(memberId))
        ..add(const TaskDueChosen('2026-10-19'))
        ..add(const TaskTextChanged('Photograph the new display'))
        ..add(const TaskPhotoRequiredChanged(true))
        ..add(TaskExampleTaken(await shot()));
      final first = await settle(bloc, (s) => s.examplePath != null);
      expect(first.errors, isEmpty);
      final example = first.examplePath!;
      expect(File(example).existsSync(), isTrue);
      expect(example, contains('/photos/task_examples/'));

      bloc.add(const TaskFormSubmitted());
      await settle(bloc, (s) => s.status == TaskFormStatus.saved);
      await bloc.close();

      final row = await db.select(db.taskUploads).getSingle();
      expect(row.assigneeId, memberId);
      expect(row.outletId, teamOutletId);
      expect(row.dueDate, '2026-10-19');
      expect(row.photoRequired, isTrue);
      expect(row.examplePath, example);
      expect(example, endsWith('${row.id}-${row.examplePhotoId}.jpg'));
      // Saved: the file stays for the upload.
      expect(File(example).existsSync(), isTrue);
    });

    test('«Save» without who, where and what says what is missing', () async {
      final bloc = TaskFormBloc.create(work, session, dueDate: '2026-10-18')
        ..add(const TaskTextChanged('   '))
        ..add(const TaskFormSubmitted());
      final state = await settle(bloc, (s) => s.errors.isNotEmpty);
      expect(state.errors, {
        TaskFormError.assignee,
        TaskFormError.outlet,
        TaskFormError.text,
      });
      await bloc.close();
      expect(await db.select(db.taskUploads).get(), isEmpty);
    });

    test(
      'a new example replaces the old; a form left unsaved deletes it',
      () async {
        final bloc = TaskFormBloc.create(work, session, dueDate: '2026-10-18')
          ..add(TaskExampleTaken(await shot()));
        final first = (await settle(
          bloc,
          (s) => s.examplePath != null,
        )).examplePath!;
        bloc.add(TaskExampleTaken(await shot()));
        final second = (await settle(
          bloc,
          (s) => s.examplePath != null && s.examplePath != first,
        )).examplePath!;
        expect(File(first).existsSync(), isFalse);
        expect(File(second).existsSync(), isTrue);

        bloc.add(const TaskExampleRemoved());
        await settle(bloc, (s) => s.examplePath == null);
        expect(File(second).existsSync(), isFalse);

        bloc.add(TaskExampleTaken(await shot()));
        final third = (await settle(
          bloc,
          (s) => s.examplePath != null,
        )).examplePath!;
        await bloc.close();
        expect(File(third).existsSync(), isFalse);
      },
    );

    test('closed while saving: the example stays with the task', () async {
      final bloc = TaskFormBloc.create(
        work,
        session,
        assigneeId: memberId,
        outletId: teamOutletId,
        dueDate: '2026-10-18',
      )..add(const TaskTextChanged('Check'));
      bloc.add(TaskExampleTaken(await shot()));
      final example = (await settle(
        bloc,
        (s) => s.examplePath != null,
      )).examplePath!;
      bloc.add(const TaskFormSubmitted());
      await settle(bloc, (s) => s.status == TaskFormStatus.saving);
      await bloc.close();

      final row = await db
          .select(db.taskUploads)
          .watchSingleOrNull()
          .firstWhere((r) => r != null)
          .timeout(const Duration(seconds: 5));
      expect(row!.examplePath, example);
      expect(File(example).existsSync(), isTrue);
    });

    test('a save that fails says so and can be tried again', () async {
      final errors = <Object>[];
      work = fieldWork(
        db,
        dir,
        camera: camera,
        team: true,
        clock: () => DateTime.utc(2026, 10, 18, 12, 40),
        onError: (e, _) => errors.add(e),
      );
      await db.customStatement('DROP TABLE task_uploads');
      final bloc =
          TaskFormBloc.create(
              work,
              session,
              assigneeId: memberId,
              outletId: teamOutletId,
              dueDate: '2026-10-18',
            )
            ..add(const TaskTextChanged('Check'))
            ..add(const TaskFormSubmitted());
      final state = await settle(
        bloc,
        (s) => s.errors.contains(TaskFormError.save),
      );
      expect(state.status, TaskFormStatus.editing);
      expect(errors, hasLength(1));
      await bloc.close();
    });

    test(
      'a change sends only what changed; nothing changed — nothing sent',
      () async {
        const task = SetTask(
          id: 't1',
          assigneeId: memberId,
          authorId: userId,
          outletId: teamOutletId,
          dueDate: '2026-10-18',
          description: 'Old',
          photoRequired: false,
          state: SetTaskState.open,
          canChange: true,
        );
        var bloc = TaskFormBloc.edit(work, session, task)
          ..add(const TaskFormSubmitted());
        await settle(bloc, (s) => s.status == TaskFormStatus.saved);
        await bloc.close();
        expect(await db.select(db.taskChanges).get(), isEmpty);

        bloc = TaskFormBloc.edit(work, session, task)
          ..add(const TaskDueChosen('2026-10-20'))
          ..add(const TaskFormSubmitted());
        await settle(bloc, (s) => s.status == TaskFormStatus.saved);
        await bloc.close();
        final change = await db.select(db.taskChanges).getSingle();
        expect((change.description, change.dueDate), (null, '2026-10-20'));
      },
    );

    test('the assignees: the user first, then the team', () async {
      expect(await assignees(work.team!, session, me: 'Me'), [
        (userId, 'Me'),
        (memberId, 'Anna'),
        (otherMemberId, 'Boris'),
      ]);
    });
  });
}
