import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/product_block.dart';

/// Issue #281 on the block by SKU: prices down the list with the keyboard bar, without lifting a
/// finger off the keyboard to scroll.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_keyboard_block_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c9' * 32);
    work = fieldWork(db, dir, clock: () => DateTime(2026, 10, 20, 11, 30));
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

  Finder priceOf(int i) => find.descendant(
    of: find.byKey(Key('product.${productId(i)}')),
    matching: find.byType(EditableText),
  );

  bool hasFocus(WidgetTester tester, int i) =>
      priceOf(i).evaluate().isNotEmpty &&
      tester.widget<EditableText>(priceOf(i)).focusNode.hasFocus;

  /// Opens the block with «Yes» in all three rows, then the keyboard comes up.
  Future<void> openWithPrices(WidgetTester tester) async {
    await seedField(db, config: productBlockConfig());
    await seedProducts(db, 3);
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
    for (final i in [1, 2, 3]) {
      await tester.tap(
        find.descendant(
          of: find.byKey(Key('product.${productId(i)}')),
          matching: find.byKey(const Key('answer.yes')),
        ),
      );
      await tester.pumpAndSettle();
    }
    // A phone: the list scrolls, and the keyboard takes 300 px.
    tester.view.physicalSize = const Size(420, 900);
    tester.view.viewInsets = const FakeViewPadding(bottom: 300);
    await tester.pumpAndSettle();
  }

  testScreens('prices down the list with ↓ and «Готово»', (tester) async {
    await openWithPrices(tester);

    await tester.tap(priceOf(1));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('keyboard.done')), findsOneWidget);
    expect(hasFocus(tester, 1), isTrue);
    // The first field of the screen: nothing above.
    expect(
      tester
          .widget<IconButton>(find.byKey(const Key('keyboard.previous')))
          .onPressed,
      isNull,
    );

    for (final i in [2, 3]) {
      await tester.tap(find.byKey(const Key('keyboard.next')));
      await tester.pumpAndSettle();
      expect(hasFocus(tester, i), isTrue, reason: 'row $i');
    }
    // The last row's price: ↓ has nowhere to go.
    await tester.tap(find.byKey(const Key('keyboard.next')));
    await tester.pumpAndSettle();
    expect(hasFocus(tester, 3), isTrue);
    expect(
      tester
          .widget<IconButton>(find.byKey(const Key('keyboard.next')))
          .onPressed,
      isNull,
    );

    await tester.tap(find.byKey(const Key('keyboard.done')));
    await tester.pumpAndSettle();
    expect(hasFocus(tester, 3), isFalse);
    expect(find.byKey(const Key('keyboard.done')), findsNothing);
  });

  testScreens('dragging the list closes the keyboard', (tester) async {
    await openWithPrices(tester);
    await tester.tap(priceOf(1));
    await tester.pumpAndSettle();
    expect(hasFocus(tester, 1), isTrue);

    await tester.drag(find.byKey(const Key('rows')), const Offset(0, -80));
    await tester.pumpAndSettle();

    expect(hasFocus(tester, 1), isFalse);
  });

  testScreens('a tap outside the field closes the keyboard', (tester) async {
    await openWithPrices(tester);
    await tester.tap(priceOf(1));
    await tester.pumpAndSettle();
    expect(hasFocus(tester, 1), isTrue);

    await tester.tap(find.byType(AppBar));
    await tester.pumpAndSettle();

    expect(hasFocus(tester, 1), isFalse);
  });
}
