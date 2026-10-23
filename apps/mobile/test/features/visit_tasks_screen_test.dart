import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/features/visit/tasks_block.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/ui/widgets/test_id.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/closing.dart';
import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/fake_monotonic.dart';
import '../helpers/field_harness.dart';
import '../helpers/tasks.dart';

/// Widget tests of task 4.10 (S4-1, В2, Г10): the block «Tasks» on top of the visit overview and
/// the marks of outlets with open tasks.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late DateTime now;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    // 11:30 in Warsaw; the tasks end at midnight there.
    now = DateTime.utc(2026, 10, 18, 9, 30);
    dir = Directory.systemTemp.createTempSync('sfa_visit_tasks_screen');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'e5' * 32);
    work = fieldWork(
      db,
      dir,
      camera: FakeCamera(dir),
      clock: () => now,
      visits: VisitStore(db, clock: () => now, monotonic: FakeMonotonic()),
    );
    await seedField(db, config: quickConfig());
    await seedSettings(db);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: HomeScreen(session: session, work: work),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  Future<void> plan() => db
      .into(db.visitPlans)
      .insert(
        VisitPlansCompanion.insert(
          id: 'plan-a',
          userId: const Value(userId),
          outletId: outletA,
          date: '2026-10-18',
          position: const Value(1),
        ),
      );

  Future<void> startAtA(WidgetTester tester) async {
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.quick');
    expect(find.byKey(const Key('visit.blocks')), findsOneWidget);
  }

  Future<List<TaskResultRow>> results(WidgetTester tester) async =>
      (await tester.runAsync(() => db.select(db.taskResults).get()))!;

  testScreens('S4-1: the block «Tasks» on top of the overview; «Done» of a '
      'task that needs a photo waits for one; the result goes with the '
      'finished visit and shows when it is read', (tester) async {
    final example = File('${dir.path}/example.jpg')
      ..writeAsBytesSync(testJpeg());
    await insertTask(
      db,
      't1',
      outlet: outletA,
      description: 'Photograph the new display',
      photoRequired: true,
      examplePhotoId: 'e1',
      examplePath: example.path,
    );
    await show(tester);
    await startAtA(tester);

    // On top of the blocks: text, due date, «Photo required», the example.
    final children =
        (tester
                    .widget<ListView>(find.byKey(const Key('visit.blocks')))
                    .childrenDelegate
                as SliverChildListDelegate)
            .children;
    final tasksAt = children.indexWhere((w) => w is TasksBlock);
    final blockAt = children.indexWhere(
      (w) =>
          w is Padding &&
          w.child is TestId &&
          (w.child! as TestId).child.key == const Key('block.main'),
    );
    expect(tasksAt, isNonNegative);
    expect(tasksAt, lessThan(blockAt));
    expect(find.text('Photograph the new display'), findsOneWidget);
    expect(
      tester.widget<Text>(find.byKey(const Key('task.t1.due'))).data,
      'Due Sun, Oct 18 · Photo required',
    );
    expect(find.byKey(const Key('task.t1.example')), findsOneWidget);
    await tapKey(tester, 'task.t1.example');
    expect(find.text('Example'), findsWidgets);
    await tester.pageBack();
    await tester.pumpAndSettle();

    await tapKey(tester, 'task.t1.done');
    expect(
      find.text('This task needs a photo. Take one, then mark it done.'),
      findsOneWidget,
    );
    expect(await results(tester), isEmpty);
    // The message goes before the camera opens.
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();

    await tapKey(tester, 'task.t1.photo.add');
    await tapKey(tester, 'camera.shutter');
    await tapKey(tester, 'camera.done');
    await tapKey(tester, 'camera.close');
    expect(find.bySemanticsLabel('Photo, Waiting for upload'), findsOneWidget);
    await tapKey(tester, 'task.t1.done');
    await tester.enterText(
      find.descendant(
        of: find.byKey(const Key('task.t1.comment')),
        matching: find.byType(TextField),
      ),
      'Display moved to the entrance',
    );
    await tester.pumpAndSettle();
    final result = (await results(tester)).single;
    expect(result.done, isTrue);
    expect(result.comment, 'Display moved to the entrance');

    // The visit finishes as before: tasks do not block it (В2).
    await tapKey(tester, 'block.main');
    await tester.tap(find.byKey(const Key('answer.yes')).first);
    await tester.pumpAndSettle();
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tapKey(tester, 'visit.finish');
    await tapKey(tester, 'confirm.finish');
    final outbox = (await tester.runAsync(() => db.select(db.outbox).get()))!;
    expect(
      {for (final o in outbox) o.kind},
      {OutboxKind.visit, OutboxKind.photo},
    );

    // Read: what was sent, without inputs.
    await tapKey(tester, 'tab.day');
    await tester.tap(find.text('Corner Shop').first);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('task.t1.state')), findsOneWidget);
    expect(find.text('Done'), findsWidgets);
    expect(find.text('Display moved to the entrance'), findsOneWidget);
    expect(find.byKey(const Key('task.t1.done')), findsNothing);
    expect(find.byKey(const Key('task.t1.photo.add')), findsNothing);
  });

  testScreens('a visit at an outlet without tasks of the worker has no block', (
    tester,
  ) async {
    await insertTask(db, 't2', outlet: outletB);
    await insertTask(db, 't3', outlet: outletA, assignee: supervisorId);
    await show(tester);
    await startAtA(tester);
    expect(find.byKey(const Key('visit.tasks')), findsNothing);
  });

  testScreens('an example photo not on the phone yet is said so', (
    tester,
  ) async {
    await insertTask(db, 't2', outlet: outletA, examplePhotoId: 'e2');
    await show(tester);
    await startAtA(tester);
    expect(find.byKey(const Key('task.t2.example_missing')), findsOneWidget);
    expect(find.byKey(const Key('task.t2.example')), findsNothing);
  });

  testScreens('the mark of open tasks on «Outlets» and «My day»; gone once a '
      'finished visit did the task, and after the due day', (tester) async {
    await plan();
    await insertTask(db, 't1', outlet: outletA);
    await insertTask(db, 't2', outlet: outletA);
    await insertTask(
      db,
      't3',
      outlet: outletB,
      expiresAt: now.add(const Duration(minutes: 1)),
    );
    await show(tester);

    expect(find.byKey(const Key('day.plan.plan-a.tasks')), findsOneWidget);
    expect(find.text('2 tasks'), findsOneWidget);
    await tapKey(tester, 'tab.outlets');
    expect(find.byKey(Key('outlet.$outletA.tasks')), findsOneWidget);
    expect(find.text('1 task'), findsOneWidget);

    await work.visits.createDraft(
      id: 'v1',
      userId: userId,
      projectId: projectId,
      outletId: outletA,
      configVersion: 1,
      templateKey: 'quick',
      startedAt: now,
    );
    await work.visits.setTaskDone('v1', 't1', done: true);
    await work.visits.setTaskDone('v1', 't2', done: true);
    await work.visits.complete('v1', finishedAt: now);
    // Expired: the next build does not count it.
    now = now.add(const Duration(minutes: 2));
    await tester.pumpAndSettle();

    expect(find.byKey(Key('outlet.$outletA.tasks')), findsNothing);
    expect(find.byKey(Key('outlet.$outletB.tasks')), findsNothing);
    await tapKey(tester, 'tab.day');
    expect(find.byKey(const Key('day.plan.plan-a.tasks')), findsNothing);
  });
}
