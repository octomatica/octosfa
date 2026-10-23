import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/product_block.dart';

/// Task 2.13 through the screens (S2-5, S2-UI1): the per_product block of a visit started from
/// the outlet list. Real encrypted database and visit store; platform parts are fakes.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  var now = DateTime(2026, 10, 20, 11, 30);
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  Future<void> seed({
    int products = 8,
    bool markRest = true,
    bool required = false,
  }) async {
    await seedField(db, config: productBlockConfig(required: required));
    await seedProducts(db, products, markRest: markRest);
  }

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_product_block_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c8' * 32);
    now = DateTime(2026, 10, 20, 11, 30);
    work = fieldWork(db, dir, clock: () => now);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)).first);
    await tester.tap(find.byKey(Key(key)).first);
    await tester.pumpAndSettle();
  }

  /// The visit overview of a new `shelf` visit at outlet A.
  Future<void> startVisit(WidgetTester tester) async {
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
  }

  Future<void> openBlock(WidgetTester tester) async {
    await startVisit(tester);
    await tapKey(tester, 'block.avail');
  }

  Finder row(int i) => find.byKey(Key('product.${productId(i)}'));

  Finder inRow(int i, Finder finder) =>
      find.descendant(of: row(i), matching: finder);

  /// Brings row [i] to the middle of the list, clear of the pinned category header.
  Future<void> show(WidgetTester tester, int i) async {
    if (row(i).evaluate().isEmpty) {
      await tester.scrollUntilVisible(
        row(i),
        300,
        scrollable: find
            .descendant(
              of: find.byKey(const Key('rows')),
              matching: find.byType(Scrollable),
            )
            .first,
      );
    }
    Scrollable.ensureVisible(tester.element(row(i)), alignment: 0.5);
    await tester.pumpAndSettle();
  }

  Future<void> answer(WidgetTester tester, int i, bool yes) async {
    await show(tester, i);
    await tester.tap(
      inRow(i, find.byKey(Key(yes ? 'answer.yes' : 'answer.no'))),
    );
    await tester.pumpAndSettle();
  }

  Future<void> tapIn(WidgetTester tester, int i, String key) async {
    await show(tester, i);
    await tester.tap(inRow(i, find.byKey(Key(key))));
    await tester.pumpAndSettle();
  }

  /// A tall phone: every row of a short list is built.
  void tall(WidgetTester tester) {
    tester.view.physicalSize = const Size(420, 2400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
  }

  String counter(WidgetTester tester) =>
      tester.widget<Text>(find.byKey(const Key('block.counter'))).data!;

  Future<Map<String, Object?>> saved() async => {
    for (final a in await db.select(db.answers).get())
      '${a.questionKey}@${a.product}': jsonDecode(a.value),
  };

  testScreens(
    'S2-5: a row answers in place; «No» opens the reason, «Yes» the price',
    (tester) async {
      tall(tester);
      await seed();
      await openBlock(tester);

      expect(counter(tester), 'Filled 0 of 8');
      expect(inRow(1, find.text('Product 001')), findsOneWidget);
      expect(inRow(1, find.text('Alpha · 0.5 l · SKU-001')), findsOneWidget);
      expect(
        inRow(1, find.byKey(const Key('product.status.empty'))),
        findsOneWidget,
      );
      expect(inRow(1, find.byKey(const Key('question.price'))), findsNothing);

      await answer(tester, 1, false);
      expect(
        inRow(1, find.byKey(const Key('question.reason'))),
        findsOneWidget,
      );
      expect(inRow(1, find.byKey(const Key('question.price'))), findsNothing);
      // Started without its reason: a gap.
      expect(
        inRow(1, find.byKey(const Key('product.status.gap'))),
        findsOneWidget,
      );
      await tapIn(tester, 1, 'choice.no_stock');
      expect(
        inRow(1, find.byKey(const Key('product.status.done'))),
        findsOneWidget,
      );
      expect(counter(tester), 'Filled 1 of 8');

      await answer(tester, 2, true);
      expect(inRow(2, find.byKey(const Key('question.price'))), findsOneWidget);
      expect(inRow(2, find.byKey(const Key('question.reason'))), findsNothing);
      await tester.enterText(inRow(2, find.byType(TextField)), '4.90');
      await tester.pumpAndSettle();
      expect(counter(tester), 'Filled 2 of 8');

      expect(await saved(), {
        'on_shelf@${productId(1)}': false,
        'reason@${productId(1)}': 'no_stock',
        'on_shelf@${productId(2)}': true,
        'price@${productId(2)}': '4.90',
      });
    },
  );

  testScreens('S2-UI1: an answer in a row rebuilds that row, not the others', (
    tester,
  ) async {
    tall(tester);
    await seed();
    await openBlock(tester);
    await show(tester, 3);
    final rowPattern = RegExp(r'^product\.[0-9a-f-]{36}$');
    final before = find
        .byWidgetPredicate(
          (w) =>
              w.key is ValueKey<String> &&
              rowPattern.hasMatch((w.key! as ValueKey<String>).value),
        )
        .evaluate()
        .toSet();
    expect(before.length, greaterThan(3));
    final rebuilt = <String>[];
    debugOnRebuildDirtyWidget = (element, _) {
      if (before.contains(element)) {
        rebuilt.add((element.widget.key! as ValueKey<String>).value);
      }
    };
    addTearDown(() => debugOnRebuildDirtyWidget = null);

    await tester.tap(inRow(3, find.byKey(const Key('answer.yes'))));
    await tester.pumpAndSettle();

    expect(rebuilt.toSet(), {'product.${productId(3)}'});
  });

  testScreens(
    'S2-5: search by name and code, status chips, brand and category',
    (tester) async {
      tall(tester);
      await seed(products: 8);
      await openBlock(tester);
      // Categories in blocks of 2: bakery 1–2, dairy 3–4, drinks 5–6, snacks 7–8; sticky headers.
      expect(find.text('bakery · 2'), findsOneWidget);

      await tester.enterText(find.byKey(const Key('rows.search')), 'sku-00');
      await tester.pumpAndSettle();
      expect(row(8), findsOneWidget);
      await tester.enterText(
        find.byKey(const Key('rows.search')),
        'product 004',
      );
      await tester.pumpAndSettle();
      expect(row(4), findsOneWidget);
      expect(row(1), findsNothing);
      await tapKey(tester, 'rows.search.clear');
      expect(row(1), findsOneWidget);

      await answer(tester, 1, true);
      await answer(tester, 2, false);
      await tapKey(tester, 'rows.filter.unfilled');
      expect(row(1), findsNothing);
      expect(row(2), findsNothing);
      expect(row(3), findsOneWidget);
      // A row answered under «Not filled» stays until the filter changes.
      await answer(tester, 3, false);
      expect(row(3), findsOneWidget);

      await tapKey(tester, 'rows.filter.gaps');
      // 1 needs its price, 2 and 3 their reason.
      expect(row(1), findsOneWidget);
      expect(row(2), findsOneWidget);
      expect(row(3), findsOneWidget);
      expect(row(4), findsNothing);

      await tapKey(tester, 'rows.filter.all');
      await tapKey(tester, 'rows.brand');
      await tapKey(tester, 'rows.value.Beta');
      expect(row(1), findsNothing);
      expect(row(2), findsOneWidget);
      await tapKey(tester, 'rows.category');
      await tapKey(tester, 'rows.value.dairy');
      expect(row(2), findsNothing);
      expect(row(4), findsOneWidget);
      expect(find.text('dairy · 1'), findsOneWidget);

      await tapKey(tester, 'rows.filter.unfilled');
      await tester.enterText(find.byKey(const Key('rows.search')), 'nothing');
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('rows.none')), findsOneWidget);
    },
  );

  testScreens(
    'RFC-4: after a tap that fills a row in, the list moves to the next empty row',
    (tester) async {
      await seed(products: 40);
      await openBlock(tester);
      final visit = await db.select(db.visits).getSingle();
      // Rows 2–30 are filled in: the next empty row after 1 is 31, far below and not built.
      for (var i = 2; i <= 30; i++) {
        await work.visits.saveAnswer(
          visit.id,
          'on_shelf',
          false,
          product: productId(i),
        );
        await work.visits.saveAnswer(
          visit.id,
          'reason',
          'delisted',
          product: productId(i),
        );
      }
      await tester.pumpAndSettle();
      expect(row(31), findsNothing);

      await answer(tester, 1, false);
      // A row started but not filled in yet: the list stays.
      expect(row(31), findsNothing);
      await tapIn(tester, 1, 'choice.no_stock');

      expect(row(31), findsOneWidget);
      final list = tester.getRect(find.byKey(const Key('rows')));
      final top = tester.getTopLeft(row(31)).dy;
      expect(top, inInclusiveRange(list.top, list.bottom - 50));

      // A typed answer does not move the list: the worker is still typing.
      await answer(tester, 31, true);
      final at = tester.getTopLeft(row(31)).dy;
      await tester.enterText(inRow(31, find.byType(TextField)), '5');
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(row(31)).dy, at);
      // «Done» on the keyboard ends the price: the list moves to row 32.
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(row(31)).dy, lessThan(at));
      expect(row(32), findsOneWidget);
    },
  );

  testScreens(
    'RFC-4: «Mark the rest» answers «Yes» in the empty rows of the filter, with undo',
    (tester) async {
      tall(tester);
      await seed(products: 6);
      await openBlock(tester);
      await answer(tester, 1, false);
      await tapKey(tester, 'rows.brand');
      await tapKey(tester, 'rows.value.Alpha');

      await tapKey(tester, 'block.mark_rest');
      // Alpha: 1, 3, 5; 1 is answered.
      expect(find.text('Mark 2 products as on the shelf?'), findsOneWidget);
      await tapKey(tester, 'mark_rest.cancel');
      expect((await saved()).length, 1);

      await tapKey(tester, 'block.mark_rest');
      await tapKey(tester, 'mark_rest.confirm');
      expect(await saved(), {
        'on_shelf@${productId(1)}': false,
        'on_shelf@${productId(3)}': true,
        'on_shelf@${productId(5)}': true,
      });
      expect(find.text('Marked 2 products.'), findsOneWidget);

      await tester.tap(find.byKey(const Key('mark_rest.undo')));
      await tester.pumpAndSettle();
      expect(await saved(), {'on_shelf@${productId(1)}': false});
    },
  );

  testScreens(
    'RFC-4: the snack bar of «Mark the rest» goes after 10 s; undo no longer applies',
    (tester) async {
      await seed(products: 2);
      await openBlock(tester);
      await tapKey(tester, 'block.mark_rest');
      await tapKey(tester, 'mark_rest.confirm');
      expect((await saved()).length, 2);

      now = now.add(const Duration(seconds: 11));
      await tester.pump(const Duration(seconds: 11));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('mark_rest.undo')), findsNothing);
      expect((await saved()).length, 2);
    },
  );

  testScreens('RFC-4: without the project flag there is no «Mark the rest»', (
    tester,
  ) async {
    await seed(markRest: false);
    await openBlock(tester);
    expect(find.byKey(const Key('block.mark_rest')), findsNothing);
    expect(find.byKey(const Key('block.next')), findsOneWidget);
  });

  testScreens(
    'the finish check lists a per_product block once and opens its rows with gaps',
    (tester) async {
      tall(tester);
      await seed(products: 3, required: true);
      await startVisit(tester);
      await tapKey(tester, 'block.avail');
      await answer(tester, 2, true);
      await tester.pageBack();
      await tester.pumpAndSettle();

      await tapKey(tester, 'visit.finish');
      expect(find.byKey(const Key('gaps.avail')), findsOneWidget);
      expect(find.text('3 products have gaps'), findsOneWidget);
      await tapKey(tester, 'gaps.avail');

      final chip = tester.widget<ChoiceChip>(
        find.byKey(const Key('rows.filter.gaps')),
      );
      expect(chip.selected, isTrue);
      expect(row(1), findsOneWidget);
      expect(row(2), findsOneWidget);
      expect(inRow(2, find.byKey(const Key('question.error'))), findsOneWidget);

      // The rows not started are gaps now, yet still not filled: «Mark the rest» takes them.
      await tapKey(tester, 'block.mark_rest');
      expect(find.text('Mark 2 products as on the shelf?'), findsOneWidget);
      await tapKey(tester, 'mark_rest.confirm');
      expect(await saved(), {
        'on_shelf@${productId(1)}': true,
        'on_shelf@${productId(2)}': true,
        'on_shelf@${productId(3)}': true,
      });
      await tapKey(tester, 'rows.filter.unfilled');
      expect(find.byKey(const Key('rows.none')), findsOneWidget);

      await tapKey(tester, 'block.next');
      expect(find.text('After'), findsOneWidget);
    },
  );

  testScreens('a photo in a row belongs to the answer of its SKU', (
    tester,
  ) async {
    tall(tester);
    await seed(products: 2);
    await openBlock(tester);
    await answer(tester, 2, true);
    await tapKey(tester, 'photo.add.shelf_photo@${productId(2)}');
    await tapKey(tester, 'camera.shutter');
    await tapKey(tester, 'camera.done');
    await tapKey(tester, 'camera.close');
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 200)),
    );
    await tester.pumpAndSettle();

    final photo = await db.select(db.photos).getSingle();
    expect((await saved())['shelf_photo@${productId(2)}'], [photo.id]);
    expect(inRow(2, find.bySemanticsLabel(RegExp('^Photo, '))), findsOneWidget);
    expect(inRow(1, find.bySemanticsLabel(RegExp('^Photo, '))), findsNothing);
  });
}
