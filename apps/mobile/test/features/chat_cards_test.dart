import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/api/generated/export.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/chat/chat_cards.dart';
import 'package:sfa/features/home/outlets_tab.dart';
import 'package:sfa/features/team/set_task_screen.dart';
import 'package:sfa/features/visit/visit_screen.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/tasks.dart';
import '../helpers/team.dart';

/// Cards of outlets, visits and tasks in a chat open their own screens from the phone's data
/// (RFC-4 «Мессенджер», ADR-0114 p. 4; scenario C-1).
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late FieldChatCards cards;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  ChatEntity entity(ChatEntityKind kind, String id) =>
      ChatEntity(kind: kind, id: id);

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_chat_cards');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'e7' * 32);
    await seedField(db);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  void make({bool team = false}) {
    work = fieldWork(db, dir, team: team);
    cards = FieldChatCards(session: session, work: work);
  }

  Future<void> visit(String id, {String user = userId}) => db
      .into(db.visits)
      .insert(
        VisitsCompanion.insert(
          id: id,
          userId: user,
          projectId: projectId,
          outletId: outletA,
          configVersion: 1,
          templateKey: 'slice1_visit',
          status: VisitStatus.completed,
          startedAt: DateTime.utc(2026, 10, 18, 9),
        ),
      );

  /// A screen with one button that opens [e] as a card would; what [ChatCards.open] answered,
  /// once its screen is closed.
  Future<List<bool>> host(WidgetTester tester, ChatEntity e) async {
    final results = <bool>[];
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        supportedLocales: AppLocalization.locales,
        theme: SfaTheme.light(),
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              key: const Key('open'),
              onPressed: () async => results.add(await cards.open(context, e)),
              child: const SizedBox.square(dimension: 40),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.byKey(const Key('open')));
    await tester.pumpAndSettle();
    return results;
  }

  test('names: the outlet, the own visit by its outlet and day, the task by '
      'its text and outlet; others are not on the phone', () async {
    make();
    await visit('v1');
    await visit('v2', user: memberId);
    await insertTask(db, 't1', outlet: outletB, description: 'New display');

    final outlet = await cards.describe(entity(ChatEntityKind.outlet, outletA));
    expect(outlet?.title, 'Corner Shop');
    expect(outlet?.subtitle, '1 Corner Shop Street');
    final own = await cards.describe(entity(ChatEntityKind.visit, 'v1'));
    expect(own?.title, 'Corner Shop');
    expect(own!.date!.isAtSameMomentAs(DateTime.utc(2026, 10, 18, 9)), isTrue);
    expect(await cards.describe(entity(ChatEntityKind.visit, 'v2')), isNull);
    final task = await cards.describe(entity(ChatEntityKind.task, 't1'));
    expect(task?.title, 'New display');
    expect(task?.subtitle, 'Big Market');
    expect(await cards.describe(entity(ChatEntityKind.outlet, 'x')), isNull);

    // Not on the phone is asked again: the next pull may bring it.
    await insertTask(db, 't2', outlet: outletA, description: 'Later');
    expect(await cards.describe(entity(ChatEntityKind.task, 't2')), isNotNull);
  });

  testScreens('an outlet opens its card', (tester) async {
    make();
    // The screen is open: the card waits until it is closed.
    await host(tester, entity(ChatEntityKind.outlet, outletA));
    expect(find.byType(OutletSheet), findsOneWidget);
  });

  testScreens('the user\'s own task opens the card of its outlet', (
    tester,
  ) async {
    make();
    await tester.runAsync(() => insertTask(db, 't1', outlet: outletB));
    // The screen is open: the card waits until it is closed.
    await host(tester, entity(ChatEntityKind.task, 't1'));
    expect(find.byType(OutletSheet), findsOneWidget);
    expect(find.text('Big Market'), findsWidgets);
  });

  testScreens('a task of the team opens for the supervisor', (tester) async {
    make(team: true);
    await tester.runAsync(() async {
      await seedTeam(db);
      await insertTask(db, 't1', outlet: teamOutletId, assignee: memberId);
    });
    // The screen is open: the card waits until it is closed.
    await host(tester, entity(ChatEntityKind.task, 't1'));
    expect(find.byType(SetTaskScreen), findsOneWidget);
  });

  testScreens('the own visit opens; a visit of someone else and an unknown '
      'task do not', (tester) async {
    make();
    await tester.runAsync(() async {
      await visit('v1');
      await visit('v2', user: memberId);
      await insertTask(db, 't9', outlet: outletA, assignee: memberId);
    });
    expect(await host(tester, entity(ChatEntityKind.visit, 'v2')), [false]);
    expect(await host(tester, entity(ChatEntityKind.task, 't9')), [false]);
    await host(tester, entity(ChatEntityKind.visit, 'v1'));
    expect(find.byType(VisitScreen), findsOneWidget);
  });
}
