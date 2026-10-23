import 'dart:async';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/team.dart';

/// Task 4.11: the supervisor's screens (RFC-4 «Режим супервайзера», ADR-0059) — the «Team» tab, a
/// member's card, a team outlet, the task form and a task set.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late StreamController<SyncStatus> status;
  late int sent;
  final now = DateTime.utc(2026, 10, 18, 12, 40);
  const session = Session(
    user: UserRow(id: userId, name: 'Supervisor', email: 's@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_team_screens_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c7' * 32);
    await seedField(db);
    work = fieldWork(db, dir, team: true, clock: () => now);
    status = StreamController<SyncStatus>.broadcast();
    sent = 0;
  });

  tearDown(() async {
    await status.close();
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: HomeScreen(
          session: session,
          work: work,
          sync: SyncControls(
            watchStatus: () => status.stream,
            syncNow: () async {},
            visitCompleted: () async => sent++,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  /// Scrolls the task form until [text] shows.
  Future<void> shown(WidgetTester tester, String text) =>
      tester.dragUntilVisible(
        find.text(text),
        find.byKey(const Key('task_form.list')),
        const Offset(0, -100),
      );

  String textOf(WidgetTester tester, String key) =>
      tester.widget<Text>(find.byKey(Key(key))).data!;

  testScreens(
    'a field worker sees no «Team», no team outlets and no «New task»',
    (tester) async {
      await show(tester);
      expect(find.byKey(const Key('tab.team')), findsNothing);
      await tapKey(tester, 'tab.outlets');
      expect(find.byKey(const Key('outlets.scope')), findsNothing);
      await tapKey(tester, 'outlet.$outletA');
      expect(find.byKey(const Key('outlet.new_task')), findsNothing);
    },
  );

  testScreens(
    'S4-4: «People» — the team as of the last sync, «long ago» marked',
    (tester) async {
      await seedTeam(db);
      await show(tester);
      await tapKey(tester, 'tab.team');

      expect(textOf(tester, 'team.as_of'), startsWith('Data as of '));
      expect(textOf(tester, 'member.$memberId.done'), '3 of 8 planned');
      expect(
        find.byKey(const Key('member.$memberId.geofence')),
        findsOneWidget,
      );
      expect(
        textOf(tester, 'member.$memberId.last_visit'),
        startsWith('Last visit: Team Shop, '),
      );
      // Anna synced 1 h 40 min ago; Boris never did.
      expect(find.byKey(const Key('member.$memberId.sync')), findsOneWidget);
      expect(find.byKey(const Key('member.$memberId.stale')), findsNothing);
      expect(
        find.descendant(
          of: find.byKey(const Key('member.$otherMemberId.stale')),
          matching: find.text('Has not synced yet'),
        ),
        findsOneWidget,
      );
      expect(
        textOf(tester, 'member.$otherMemberId.last_visit'),
        'No visits today',
      );
    },
  );

  testScreens(
    'a member\'s card: today\'s plan in order and «New task» to them',
    (tester) async {
      await seedTeam(db);
      await show(tester);
      await tapKey(tester, 'tab.team');
      await tapKey(tester, 'member.$memberId');

      final first = tester.getTopLeft(
        find.byKey(const Key('member.plan.plan-anna-1')),
      );
      final second = tester.getTopLeft(
        find.byKey(const Key('member.plan.plan-anna-2')),
      );
      expect(first.dy, lessThan(second.dy));
      expect(find.byKey(const Key('member.plan.plan-me')), findsNothing);

      await tapKey(tester, 'member.new_task');
      expect(
        find.descendant(
          of: find.byKey(const Key('task_form.assignee')),
          matching: find.text('Anna'),
        ),
        findsOneWidget,
      );
    },
  );

  testScreens('S4-6: a team outlet has no «Start visit»; «New task» there goes '
      'to who plans it today and waits for the network', (tester) async {
    await seedTeam(db);
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    expect(find.text('Team Shop'), findsNothing);
    await tester.tap(
      find.descendant(
        of: find.byKey(const Key('outlets.scope')),
        matching: find.text('Team'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Corner Shop'), findsNothing);

    await tapKey(tester, 'outlet.$teamOutletId');
    expect(find.byKey(const Key('outlet.team')), findsOneWidget);
    expect(
      find.byWidgetPredicate(
        (w) =>
            w.key is ValueKey<String> &&
            (w.key! as ValueKey<String>).value.startsWith('outlet.start.'),
      ),
      findsNothing,
    );

    await tapKey(tester, 'outlet.new_task');
    expect(
      find.descendant(
        of: find.byKey(const Key('task_form.assignee')),
        matching: find.text('Anna'),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: find.byKey(const Key('task_form.outlet')),
        matching: find.text('Team Shop'),
      ),
      findsOneWidget,
    );
    await tester.enterText(
      find.byKey(const Key('task_form.text')),
      'Put up the new price tags',
    );
    await tapKey(tester, 'task_form.photo_required');
    await tapKey(tester, 'task_form.save');

    expect(find.byKey(const Key('task_form.save')), findsNothing);
    final row = await db.select(db.taskUploads).getSingle();
    expect(
      (row.assigneeId, row.outletId, row.description, row.photoRequired),
      (memberId, teamOutletId, 'Put up the new price tags', true),
    );
    expect((await db.select(db.outbox).getSingle()).kind, OutboxKind.task);
    expect(sent, 1);
  });

  testScreens('«Set task» without who, where and what says what is missing', (
    tester,
  ) async {
    await seedTeam(db);
    await show(tester);
    await tapKey(tester, 'tab.team');
    await tapKey(tester, 'team.new_task');
    await tapKey(tester, 'task_form.save');

    expect(find.text('Choose who does the task.'), findsOneWidget);
    expect(find.text('Choose the outlet.'), findsOneWidget);
    await shown(tester, 'Write what to do.');

    await tapKey(tester, 'task_form.outlet');
    await tapKey(tester, 'task_form.outlet.$teamOutletId');
    expect(find.text('Choose the outlet.'), findsNothing);
    await shown(tester, 'Write what to do.');
    expect(await db.select(db.taskUploads).get(), isEmpty);
  });

  testScreens('«Tasks»: a task set, its status; cancelling it waits for the '
      'network', (tester) async {
    await seedTeam(db);
    await db
        .into(db.visitTasks)
        .insert(
          VisitTasksCompanion.insert(
            id: 'task-1',
            assigneeId: memberId,
            authorId: userId,
            outletId: teamOutletId,
            dueDate: '2026-10-18',
            expiresAt: DateTime.utc(2026, 10, 18, 22),
            description: 'Check the display',
            photoRequired: false,
            status: TaskStatus.open,
            examplePhotoUploaded: false,
            examplePath: const Value(null),
          ),
        );
    await show(tester);
    await tapKey(tester, 'tab.team');
    expect(find.text('Tasks (1)'), findsOneWidget);
    await tester.tap(find.text('Tasks (1)'));
    await tester.pumpAndSettle();
    expect(textOf(tester, 'set_task.task-1.state'), contains('Open'));

    await tapKey(tester, 'set_task.task-1');
    await tapKey(tester, 'set_task.cancel');
    await tapKey(tester, 'set_task.cancel.yes');

    final change = await db.select(db.taskChanges).getSingle();
    expect((change.taskId, change.cancel), ('task-1', true));
    expect(find.byKey(const Key('set_task.cancel')), findsNothing);
    expect(sent, 1);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(
      textOf(tester, 'set_task.task-1.state'),
      allOf(contains('Cancelled'), contains('change waiting for network')),
    );
  });
}
