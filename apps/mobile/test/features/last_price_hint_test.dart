import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/features/visit/product_block_screen.dart';
import 'package:sfa/features/visit/start_visit.dart';
import 'package:sfa/features/visit/visit_bloc.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/product_block.dart';
import '../helpers/l10n.dart';

/// Task 5.13 (S5-10, ADR-0072): the last price of a SKU in the outlet as a line under its `money`
/// field, never put into the answer.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_last_price_hint_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c9' * 32);
    work = fieldWork(db, dir, clock: () => DateTime(2026, 10, 20, 11, 30));
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  /// Three SKU in the block; the last pull had [priceHint] and a price of SKU 1 a week ago.
  Future<void> seed({required bool priceHint}) async {
    await seedField(db, config: productBlockConfig());
    await seedProducts(db, 3);
    await db
        .into(db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.settings,
            value: Value(jsonEncode({'price_hint': priceHint})),
          ),
        );
    await db
        .into(db.lastPrices)
        .insert(
          LastPricesCompanion.insert(
            outletId: outletA,
            productId: productId(1),
            questionKey: 'price',
            value: '4.99',
            date: '2026-10-14',
          ),
        );
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)).first);
    await tester.tap(find.byKey(Key(key)).first);
    await tester.pumpAndSettle();
  }

  Finder inRow(int i, Finder finder) => find.descendant(
    of: find.byKey(Key('product.${productId(i)}')),
    matching: finder,
  );

  /// Opens the block of a new visit at outlet A and answers «Yes» in rows 1 and 2.
  Future<void> openAndAnswer(WidgetTester tester) async {
    tester.view.physicalSize = const Size(420, 2400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: HomeScreen(session: session, work: work),
      ),
    );
    await tester.pumpAndSettle();
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.shelf');
    await tapKey(tester, 'block.avail');
    expect(find.byKey(const Key('question.last_price')), findsNothing);
    for (final i in [1, 2]) {
      await tester.tap(inRow(i, find.byKey(const Key('answer.yes'))));
      await tester.pumpAndSettle();
    }
  }

  testScreens('S5-10: the flag on — «Last time» under the price of a SKU with '
      'a last price; the field stays empty', (tester) async {
    await seed(priceHint: true);
    await openAndAnswer(tester);

    final hint = inRow(1, find.byKey(const Key('question.last_price')));
    expect(hint, findsOneWidget);
    expect(tester.widget<Text>(hint).data, 'Last time: 4.99 PLN (14.10)');
    // Not an answer: the price field is empty and nothing is saved for it.
    final field = tester.widget<TextField>(
      inRow(1, find.byType(TextField)).first,
    );
    expect(field.controller!.text, isEmpty);
    final answers = await db.select(db.answers).get();
    expect(answers.where((a) => a.questionKey == 'price'), isEmpty);
    // A SKU without a last price has no hint.
    expect(
      inRow(2, find.byKey(const Key('question.last_price'))),
      findsNothing,
    );
  });

  testScreens('S5-10: the flag off — no hint', (tester) async {
    await seed(priceHint: false);
    await openAndAnswer(tester);

    expect(inRow(1, find.byKey(const Key('question.price'))), findsOneWidget);
    expect(find.byKey(const Key('question.last_price')), findsNothing);
  });

  testScreens('a finished visit is read without hints; «Edit» shows them, '
      'but not the price of the visit day: it may be the visit\'s own', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(420, 2400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await seed(priceHint: true);
    // The price of SKU 2 is of the visit day, as the server has it once the visit is accepted.
    await db
        .into(db.lastPrices)
        .insert(
          LastPricesCompanion.insert(
            outletId: outletA,
            productId: productId(2),
            questionKey: 'price',
            value: '6.00',
            date: '2026-10-20',
          ),
        );
    final config = (await work.data.currentConfig(projectId))!;
    final visitId = await tester.runAsync(
      () async => startVisit(
        work,
        session: session,
        outlet: (await work.data.outlet(outletA))!,
        config: config,
        template: config.config.templates.single,
      ),
    );
    await tester.runAsync(() async {
      for (final i in [1, 2]) {
        await work.visits.saveAnswer(
          visitId!,
          'on_shelf',
          true,
          product: productId(i),
        );
        await work.visits.saveAnswer(
          visitId,
          'price',
          '5.00',
          product: productId(i),
        );
      }
      await work.visits.complete(
        visitId!,
        finishedAt: DateTime(2026, 10, 20, 11, 40),
      );
    });
    final bloc = VisitBloc(work, visitId!)..add(const VisitOpened());
    addTearDown(bloc.close);
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: BlocProvider.value(
          value: bloc,
          child: ProductBlockScreen(work: work, index: 0),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(bloc.state.stage, VisitStage.viewing);
    expect(inRow(1, find.byKey(const Key('question.price'))), findsOneWidget);
    expect(find.byKey(const Key('question.last_price')), findsNothing);

    bloc.add(const EditRequested());
    await tester.pumpAndSettle();

    expect(bloc.state.stage, VisitStage.open);
    expect(
      tester
          .widget<Text>(inRow(1, find.byKey(const Key('question.last_price'))))
          .data,
      'Last time: 4.99 PLN (14.10)',
    );
    expect(
      inRow(2, find.byKey(const Key('question.last_price'))),
      findsNothing,
    );
  });

  test('the hint text: the region separator, the currency, day and month', () {
    const price = LastPriceRow(
      outletId: 'o',
      productId: 'p',
      questionKey: 'price',
      value: '4.99',
      date: '2026-10-14',
    );
    expect(lastPriceHint(price, 'PLN', ',', en), 'Last time: 4,99 PLN (14.10)');
    expect(lastPriceHint(price, '', '.', en), 'Last time: 4.99 (14.10)');
  });
}
