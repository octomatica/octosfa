import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/orders.dart';
import 'package:sfa/features/orders/order_catalog_bloc.dart';
import 'package:sfa/features/orders/order_draft_bloc.dart';
import 'package:sfa/features/orders/order_entry.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/orders.dart';

/// Task O.13: the draft screen, the catalog, the tree of groups and «Quantity» on screen (RFC-4
/// «Заказы»; spec §9, §10, R-DATA-3, R-DATA-7; §20 No. 8, 11–14, 25, 27, 29).
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late OrderData orders;
  final now = DateTime.utc(2026, 11, 11, 9);

  final aqua = sku(1);
  final cola = sku(2);
  final energy = sku(3);
  final apple = sku(4);
  final orange = sku(5);

  Future<void> seedCatalog({Map<String, Object?>? settings}) async {
    await seedOrders(
      db,
      orders: settings,
      outlets: {outletA: outletOrderDataJson(outletA)},
    );
    await putProduct(db, aqua, 'Aqua 0.5');
    await putProduct(db, cola, 'Cola 1 l');
    await putProduct(db, energy, 'Energy Up');
    await putProduct(db, apple, 'Juice apple');
    await putProduct(db, orange, 'Juice orange');
    await putPrice(db, aqua, listBase, '2.50');
    await putPrice(db, aqua, listWholesale, '2.00');
    await putPrice(db, cola, listBase, '3.00');
    await putPrice(db, energy, listBase, '4.00');
    await putPrice(db, apple, listBase, '100.00');
    await putPrice(db, apple, listWholesale, '90.00');
    await putStock(db, aqua, 240);
    await putStock(db, cola, 3);
    await putStock(db, energy, 0);
    await putStock(db, apple, 30);
    await putStock(db, orange, 18);
    await putGroup(db, groupDrinks, 'Drinks', sortIndex: 1);
    await putGroup(
      db,
      groupWater,
      'Water',
      parent: groupDrinks,
      products: [aqua, cola],
    );
    await putGroup(
      db,
      groupJuice,
      'Juice',
      parent: groupDrinks,
      products: [apple, orange],
    );
    await putGroup(db, groupSnacks, 'Snacks', products: [energy]);
  }

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_order_draft_screens_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'b2' * 32);
    work = fieldWork(db, dir, clock: () => now, orders: true);
    orders = work.orders!;
    await seedField(db);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester, {Locale? locale}) async {
    // Tall enough for the whole catalog of the tests.
    tester.view.physicalSize = const Size(1200, 2800);
    tester.view.devicePixelRatio = 1.5;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MaterialApp(
        locale: locale,
        localizationsDelegates: AppLocalization.delegates,
        supportedLocales: AppLocalization.locales,
        theme: SfaTheme.light(),
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              key: const Key('open'),
              onPressed: () => openOrder(
                context,
                userId: userId,
                projectId: projectId,
                work: work,
                outletId: outletA,
              ),
              child: const SizedBox.square(dimension: 48),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.byKey(const Key('open')));
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  Future<T> io<T>(WidgetTester tester, Future<T> Function() run) async =>
      (await tester.runAsync(run)) as T;

  Future<void> lines(WidgetTester tester, List<(String, int, String)> lines) =>
      io(
        tester,
        () => orders.saveLines(userId, outletA, [
          for (final (product, quantity, list) in lines)
            LineChange(
              productId: product,
              quantity: quantity,
              priceListId: list,
            ),
        ]),
      );

  Finder inDraft(Finder f) =>
      find.descendant(of: find.byKey(const Key('order.draft')), matching: f);

  Future<void> scrollTo(WidgetTester tester, Finder f) =>
      tester.scrollUntilVisible(
        f,
        200,
        scrollable: find.descendant(
          of: find.byKey(const Key('order.draft')),
          matching: find.byType(Scrollable),
        ),
      );

  testScreens('the draft groups lines by stock with price, VAT, sum and «N of '
      'M in stock»; totals of the order (spec §10)', (tester) async {
    await seedCatalog();
    await putDraft(db, outletId: outletA);
    await putLine(db, outletId: outletA, product: aqua, quantity: 48);
    await putLine(
      db,
      outletId: outletA,
      product: apple,
      quantity: 3,
      position: 1,
    );
    await putLine(
      db,
      outletId: outletA,
      product: energy,
      quantity: 24,
      position: 2,
    );
    await putStock(db, apple, 2);
    await show(tester);
    expect(find.byKey(const Key('order.draft')), findsOneWidget);
    expect(find.text('Added products · 1'), findsOneWidget);
    expect(find.text('Partly available · 1'), findsOneWidget);
    expect(find.text('Out of stock · 1'), findsOneWidget);
    expect(find.text('48 of 240 in stock'), findsOneWidget);
    expect(find.text('3, only 2 in stock'), findsOneWidget);
    expect(find.text('24, 0 in stock'), findsOneWidget);
    // 3 × 100.00 = 300.00, VAT 23% extracted: 56.10.
    expect(find.byKey(Key('order.line_sum.$apple')), findsOneWidget);
    expect(find.text('300.00 EUR'), findsOneWidget);
    expect(find.text('VAT 56.10'), findsOneWidget);
    expect(find.text('VAT 23%'), findsOneWidget);
    await scrollTo(tester, find.byKey(const Key('order.totals')));
    // 48 × 2.50 + 300.00 + 24 × 4.00 = 516.00.
    expect(
      tester.widget<Text>(find.byKey(const Key('order.totals.items'))).data,
      '3',
    );
    expect(
      tester.widget<Text>(find.byKey(const Key('order.totals.pieces'))).data,
      '75',
    );
    expect(
      tester.widget<Text>(find.byKey(const Key('order.totals.sum'))).data,
      '516.00 EUR',
    );
    // Complete details and every line priced: the draft can be sent (spec §6.3).
    expect(
      tester
          .widget<FilledButton>(find.byKey(const Key('order.send')))
          .onPressed,
      isNotNull,
    );
  });

  testScreens('an empty draft says so and how to add products', (tester) async {
    await seedCatalog();
    await putDraft(db, outletId: outletA);
    await show(tester);
    expect(find.text('No products in the draft.'), findsOneWidget);
    expect(find.text('Tap “Products” to add them.'), findsOneWidget);
  });

  testScreens('No. 25: a line whose SKU lost its price shows «Unavailable», is '
      'out of the totals and keeps the draft from being sent until removed', (
    tester,
  ) async {
    await seedCatalog();
    await putDraft(db, outletId: outletA);
    await lines(tester, [(aqua, 2, listBase), (cola, 1, listBase)]);
    await show(tester);
    final bloc = BlocProvider.of<OrderDraftBloc>(
      tester.element(find.byKey(const Key('order.draft'))),
    );
    expect(bloc.state.snapshot.sendable, isTrue);

    await io(tester, () => deletePrice(db, cola, listBase));
    await tester.pumpAndSettle();
    // The catalog changed under the lines (spec R-DATA-3).
    expect(find.byKey(const Key('order.prices_updated')), findsOneWidget);
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    expect(find.byKey(Key('order.unavailable.$cola')), findsOneWidget);
    expect(find.text('Unavailable'), findsOneWidget);
    expect(bloc.state.snapshot.sendable, isFalse);
    await scrollTo(tester, find.byKey(const Key('order.totals')));
    expect(
      tester.widget<Text>(find.byKey(const Key('order.totals.items'))).data,
      '1',
    );
    expect(
      tester.widget<Text>(find.byKey(const Key('order.totals.sum'))).data,
      '5.00 EUR',
    );

    // A SKU gone from the catalog: the line stays, named so (spec R-DATA-7).
    await io(tester, () => putProduct(db, aqua, 'Aqua 0.5', active: false));
    await tester.pumpAndSettle();
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    expect(find.text('Product is no longer in the catalog'), findsOneWidget);

    await tester.drag(
      find.byKey(Key('order.line.$cola')),
      const Offset(-600, 0),
    );
    await tester.pumpAndSettle();
    await tester.drag(
      find.byKey(Key('order.line.$aqua')),
      const Offset(-600, 0),
    );
    await tester.pumpAndSettle();
    expect(find.text('Product removed from the order'), findsOneWidget);
    expect(await io(tester, () => orders.lines(userId, outletA)), isEmpty);
    expect(find.byKey(const Key('order.prices_updated')), findsNothing);
  });

  testScreens('a swiped line comes back with «Undo» (RFC-4 «Черновик»)', (
    tester,
  ) async {
    await seedCatalog();
    await putDraft(db, outletId: outletA);
    await lines(tester, [(aqua, 2, listBase), (cola, 1, listBase)]);
    await show(tester);
    await tester.drag(
      find.byKey(Key('order.line.$aqua')),
      const Offset(-600, 0),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(Key('order.line.$aqua')), findsNothing);
    await tester.tap(find.byKey(const Key('order.line_restore')));
    await tester.pumpAndSettle();
    expect(find.byKey(Key('order.line.$aqua')), findsOneWidget);
    expect(
      BlocProvider.of<OrderDraftBloc>(
        tester.element(find.byKey(const Key('order.draft'))),
      ).state.removed,
      isNull,
    );
    final stored = await io(tester, () => orders.lines(userId, outletA));
    expect(
      [for (final l in stored) (l.productId, l.position)],
      [(aqua, 0), (cola, 1)],
    );
    expect(find.byKey(const Key('order.prices_updated')), findsNothing);
  });

  testScreens('spec R-DATA-3: prices changed while the app was closed — the '
      'draft says so on opening, once', (tester) async {
    await seedCatalog();
    await putDraft(db, outletId: outletA);
    await lines(tester, [(aqua, 2, listBase)]);
    await putPrice(db, aqua, listBase, '2.70');
    await show(tester);
    expect(find.text('Attention'), findsOneWidget);
    expect(
      find.text(
        'Product prices have been updated. Please check the data in your '
        'order drafts.',
      ),
      findsOneWidget,
    );
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    expect(find.text('5.40 EUR'), findsWidgets);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('open')));
    await tester.pumpAndSettle();
    expect(find.text('Attention'), findsNothing);
  });

  testScreens('No. 27: a line of 10 with stock 4 opens with 10; 11 is refused '
      'with the limit, 8 is stored', (tester) async {
    await seedCatalog();
    await putDraft(db, outletId: outletA);
    await putStock(db, apple, 4);
    await putLine(db, outletId: outletA, product: apple, quantity: 10);
    await show(tester);
    await tester.tap(find.byKey(Key('order.line.$apple')));
    await tester.pumpAndSettle();
    final field = find.byKey(const Key('order.quantity.value'));
    expect(tester.widget<TextField>(field).controller!.text, '10');
    expect(
      find.text('At most 10. 0 removes them from the order.'),
      findsOneWidget,
    );
    await tester.enterText(field, '11');
    await tester.pumpAndSettle();
    expect(find.text('Value must be at most 10'), findsOneWidget);
    expect(
      tester
          .widget<FilledButton>(find.byKey(const Key('order.quantity.save')))
          .onPressed,
      isNull,
    );
    await tester.enterText(field, '99999999999999999999');
    await tester.pumpAndSettle();
    expect(find.text('Value must be at most 10'), findsOneWidget);
    await tester.enterText(field, '8');
    await tester.pumpAndSettle();
    expect(find.text('Value must be at most 10'), findsNothing);
    // 8 × 100.00.
    expect(
      tester.widget<Text>(find.byKey(const Key('order.quantity.preview'))).data,
      '800.00 EUR',
    );
    await tapKey(tester, 'order.quantity.save');
    final stored = await io(tester, () => orders.lines(userId, outletA));
    expect(stored.single.quantity, 8);
    expect(inDraft(find.text('8, only 4 in stock')), findsOneWidget);
  });

  testScreens('No. 29: a line priced by hand under P opens with P picked; '
      'another pick is stored for the line', (tester) async {
    await seedCatalog(settings: orderSettingsJson(allowPriceListEdit: true));
    await putDraft(db, outletId: outletA);
    await putLine(
      db,
      outletId: outletA,
      product: apple,
      quantity: 2,
      priceList: listWholesale,
    );
    await show(tester);
    await tester.tap(find.byKey(Key('order.line.$apple')));
    await tester.pumpAndSettle();
    FilterChip chip(String id) =>
        tester.widget<FilterChip>(find.byKey(Key('choice.$id')));
    expect(chip(listWholesale).selected, isTrue);
    expect(chip(listBase).selected, isFalse);
    await tester.tap(find.byKey(const Key('choice.$listBase')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'order.quantity.save');
    final stored = await io(tester, () => orders.lines(userId, outletA));
    expect(stored.single.priceListId, listBase);
  });

  testScreens('«+ Products» of incomplete details says «Order details are not '
      'filled in»; «To products» of complete details opens the catalog, back '
      'goes to the draft', (tester) async {
    await seedCatalog();
    await show(tester);
    // A new draft opens on «Details».
    expect(find.text('Order details'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tapKey(tester, 'order.add_products');
    expect(find.text('Order details are not filled in'), findsOneWidget);

    await io(
      tester,
      () => db
          .update(db.orderDrafts)
          .write(
            const OrderDraftsCompanion(
              deliveryDate: Value('2026-11-13'),
              warehouseId: Value(warehouseW1),
            ),
          ),
    );
    await tester.pumpAndSettle();
    await tapKey(tester, 'order.details_card');
    expect(find.text('Order details'), findsOneWidget);
    await tapKey(tester, 'order.to_products');
    expect(find.byKey(const Key('order.catalog')), findsOneWidget);
    expect(find.text('Corner Shop · Main · Base'), findsOneWidget);
    expect(find.byTooltip('Back to draft'), findsOneWidget);
    await tester.tap(find.byKey(const Key('order.catalog.back')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('order.draft')), findsOneWidget);
    await tapKey(tester, 'order.add_products');
    expect(find.byKey(const Key('order.catalog')), findsOneWidget);
  });

  Future<void> openCatalog(
    WidgetTester tester, {
    Map<String, Object?>? settings,
    Locale? locale,
  }) async {
    await seedCatalog(settings: settings);
    await putDraft(db, outletId: outletA);
    await show(tester, locale: locale);
    await tapKey(tester, 'order.add_products');
  }

  OrderCatalogState catalogState(WidgetTester tester) =>
      BlocProvider.of<OrderCatalogBloc>(
        tester.element(find.byKey(const Key('order.catalog'))),
      ).state;

  testScreens('No. 11, 12: the catalog of the warehouse by name; a SKU out of '
      'stock says «Product out of stock»; «no price» is shown', (tester) async {
    await openCatalog(tester);
    expect(find.text('5 products'), findsOneWidget);
    expect(
      [for (final i in catalogState(tester).visible) i.product.name],
      ['Aqua 0.5', 'Cola 1 l', 'Energy Up', 'Juice apple', 'Juice orange'],
    );
    expect(find.text('In stock 240'), findsOneWidget);
    expect(find.text('no price'), findsOneWidget);
    await tester.tap(find.byKey(Key('order.product.$energy')));
    await tester.pumpAndSettle();
    expect(find.text('Product out of stock'), findsOneWidget);
    expect(catalogState(tester).selected, isEmpty);
  });

  testScreens('No. 13: two picked, 4 typed — «Value must be at most 3»; 2 is '
      'saved for both and the totals of the order follow', (tester) async {
    await openCatalog(tester);
    await tester.tap(find.byKey(Key('order.pick.$aqua')));
    await tester.tap(find.byKey(Key('order.pick.$cola')));
    await tester.pumpAndSettle();
    expect(find.text('Set quantity · 2'), findsOneWidget);
    await tapKey(tester, 'order.set_quantity');
    expect(find.text('2 products'), findsOneWidget);
    expect(find.text('in stock 240'), findsOneWidget);
    expect(find.text('in stock 3'), findsOneWidget);
    final field = find.byKey(const Key('order.quantity.value'));
    await tester.enterText(field, '4');
    await tester.pumpAndSettle();
    expect(find.text('Value must be at most 3'), findsOneWidget);
    await tester.enterText(field, '2');
    await tester.pumpAndSettle();
    // 2 × 2.50 + 2 × 3.00.
    expect(
      tester.widget<Text>(find.byKey(const Key('order.quantity.preview'))).data,
      '11.00 EUR',
    );
    await tapKey(tester, 'order.quantity.save');
    expect(catalogState(tester).selected, isEmpty);
    expect(find.text('In order: 2 items · 4 pcs'), findsOneWidget);
    expect(
      tester.widget<Text>(find.byKey(const Key('order.catalog.total'))).data,
      '11.00 EUR',
    );
    expect(find.text('In order 2 pcs · 5.00 EUR'), findsOneWidget);
    expect(find.text('Set quantity · 0'), findsOneWidget);
  });

  testScreens('No. 8: a SKU without a price under the resolved type — «Could '
      'not determine the price type…», nothing is added', (tester) async {
    await openCatalog(tester);
    await tester.tap(find.byKey(Key('order.pick.$aqua')));
    await tester.tap(find.byKey(Key('order.pick.$orange')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'order.set_quantity');
    expect(
      find.byKey(const Key('order.price_type_unresolved')),
      findsOneWidget,
    );
    expect(
      find.text(
        'Could not determine the price type for the selected products. Please '
        'add the needed products one at a time.',
      ),
      findsOneWidget,
    );
    expect(find.byKey(const Key('order.quantity')), findsNothing);
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    expect(await io(tester, () => orders.lines(userId, outletA)), isEmpty);
  });

  testScreens(
    'No. 14: the tree — checking «Drinks» checks its groups and shows '
    'their SKU; unchecking «Water» leaves «Drinks» partial',
    (tester) async {
      await openCatalog(tester);
      await tapKey(tester, 'order.groups');
      expect(find.text('Product groups'), findsOneWidget);
      await tester.tap(find.byKey(Key('order.group.$groupDrinks')));
      await tester.pumpAndSettle();
      expect(find.byKey(Key('order.group.$groupDrinks.full')), findsOneWidget);
      expect(find.byKey(Key('order.group.$groupWater.full')), findsOneWidget);
      expect(find.text('Show · 4 products'), findsOneWidget);
      await tester.tap(find.byKey(Key('order.group.$groupWater')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(Key('order.group.$groupDrinks.partial')),
        findsOneWidget,
      );
      expect(find.byKey(Key('order.group.$groupWater.none')), findsOneWidget);
      expect(find.text('Show · 2 products'), findsOneWidget);
      await tapKey(tester, 'order.groups.show');
      expect(find.text('Groups · 1'), findsOneWidget);
      expect(
        [for (final i in catalogState(tester).visible) i.product.name],
        ['Juice apple', 'Juice orange'],
      );
      await tapKey(tester, 'order.reset_filters');
      expect(find.text('Groups'), findsOneWidget);
      expect(find.text('5 products'), findsOneWidget);
    },
  );

  testScreens('the search waits about 500 ms and goes with «Hide out of '
      'stock»; nothing found — «No items to display»', (tester) async {
    await openCatalog(tester);
    await tester.enterText(find.byKey(const Key('order.search')), 'juice');
    await tester.pump(const Duration(milliseconds: 200));
    expect(find.text('5 products'), findsOneWidget);
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
    expect(find.text('2 products'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('order.search')), 'energy');
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pumpAndSettle();
    expect(find.text('1 product'), findsOneWidget);
    await tapKey(tester, 'order.hide_out_of_stock');
    expect(find.text('No items to display'), findsOneWidget);
  });

  testScreens('«Select all» picks the shown SKU with stock', (tester) async {
    await openCatalog(tester);
    await tapKey(tester, 'order.select_all');
    expect(catalogState(tester).selected, {aqua, cola, apple, orange});
    expect(find.text('Set quantity · 4'), findsOneWidget);
  });

  testScreens('the discount on products is asked only with discount_edit; '
      '«7,5» passes, «7.3» shows the rule', (tester) async {
    await openCatalog(tester, settings: orderSettingsJson(discountEdit: true));
    await tester.tap(find.byKey(Key('order.pick.$apple')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'order.set_quantity');
    await tester.enterText(find.byKey(const Key('order.quantity.value')), '2');
    final discount = find.byKey(const Key('order.quantity.discount'));
    await tester.enterText(discount, '7.3');
    await tester.pumpAndSettle();
    expect(
      find.text('Enter a discount from 0 to 99 in steps of 0.5%'),
      findsOneWidget,
    );
    await tester.enterText(discount, '7,5');
    await tester.pumpAndSettle();
    // 100.00 × 0.925 = 92.50 × 2.
    expect(
      tester.widget<Text>(find.byKey(const Key('order.quantity.preview'))).data,
      '185.00 EUR',
    );
    await tapKey(tester, 'order.quantity.save');
    final stored = await io(tester, () => orders.lines(userId, outletA));
    expect(stored.single.discount, '7.5');
    expect(find.text('In order 2 pcs · 185.00 EUR · −7.5%'), findsOneWidget);
  });

  testScreens('without discount_edit «Quantity» has no discount and shows the '
      'price type read-only «from contract»', (tester) async {
    await openCatalog(tester);
    await tester.tap(find.byKey(Key('order.pick.$apple')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'order.set_quantity');
    expect(find.byKey(const Key('order.quantity.discount')), findsNothing);
    expect(find.text('by contract'), findsOneWidget);
    expect(find.text('Base · 100.00 EUR'), findsOneWidget);
    expect(
      find.descendant(
        of: find.byKey(const Key('order.quantity')),
        matching: find.byType(FilterChip),
      ),
      findsNothing,
    );
  });

  testScreens('Russian: the catalog and the draft come from the catalogue', (
    tester,
  ) async {
    await openCatalog(tester, locale: const Locale('ru'));
    expect(find.text('Товары'), findsWidgets);
    expect(find.text('5 товаров'), findsOneWidget);
    expect(find.text('Скрыть без остатка'), findsOneWidget);
    expect(find.text('На складе 240'), findsOneWidget);
    expect(find.text('нет цены'), findsOneWidget);
    await tester.tap(find.byKey(Key('order.product.$energy')));
    await tester.pumpAndSettle();
    expect(find.text('Товар закончился'), findsOneWidget);
    await tester.tap(find.byKey(Key('order.pick.$aqua')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'order.set_quantity');
    await tester.enterText(find.byKey(const Key('order.quantity.value')), '3');
    await tester.pump();
    await tapKey(tester, 'order.quantity.save');
    expect(find.text('В заказе: 1 позиция · 3 шт'), findsOneWidget);
    expect(find.text('7.50 EUR'), findsWidgets);
    Navigator.of(tester.element(find.byKey(const Key('order.catalog')))).pop();
    await tester.pumpAndSettle();
    expect(find.text('Добавленные товары · 1'), findsOneWidget);
    expect(find.text('3 из 240 на складе'), findsOneWidget);
  });

  testScreens(
    'No. 8 with allow_price_list_edit on: a SKU whose resolved type '
    'has no price cannot be added, though it has a price under another type',
    (tester) async {
      await openCatalog(
        tester,
        settings: orderSettingsJson(allowPriceListEdit: true),
      );
      await io(tester, () => deletePrice(db, apple, listBase));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key('order.pick.$apple')));
      await tester.pumpAndSettle();
      await tapKey(tester, 'order.set_quantity');
      expect(
        find.byKey(const Key('order.price_type_unresolved')),
        findsOneWidget,
      );
      expect(find.byKey(const Key('order.quantity')), findsNothing);
    },
  );

  testScreens('the details card as on the mock-up: delivery «Fri, 13 Nov», the '
      'order discount «5% off»; the quantity hint names the stock', (
    tester,
  ) async {
    await seedCatalog(settings: orderSettingsJson(discountEdit: true));
    await putDraft(db, outletId: outletA, discount: '5');
    await show(tester);
    expect(find.text('Delivery Fri, 13 Nov · Base · 5% off'), findsOneWidget);
    await tapKey(tester, 'order.add_products');
    await tester.tap(find.byKey(Key('order.pick.$cola')));
    await tester.pumpAndSettle();
    await tapKey(tester, 'order.set_quantity');
    expect(
      find.text(
        'At most 3: the stock of Cola 1 l. 0 removes them from the order.',
      ),
      findsOneWidget,
    );
  });

  testScreens('spec R-DATA-6: a SKU record that does not parse makes only its '
      'line unavailable; screen and «can be sent» agree', (tester) async {
    await seedCatalog();
    await putDraft(db, outletId: outletA);
    await lines(tester, [(aqua, 2, listBase), (cola, 1, listBase)]);
    await putProduct(db, cola, 'Cola 1 l', weightKg: 'heavy');
    await show(tester);
    expect(find.byKey(Key('order.unavailable.$cola')), findsOneWidget);
    expect(find.byKey(Key('order.unavailable.$aqua')), findsNothing);
    expect(find.byKey(Key('order.line_sum.$aqua')), findsOneWidget);
    final bloc = BlocProvider.of<OrderDraftBloc>(
      tester.element(find.byKey(const Key('order.draft'))),
    );
    expect(bloc.state.view!.unavailableLines, 1);
    expect(bloc.state.snapshot.sendable, isFalse);
    await scrollTo(tester, find.byKey(const Key('order.totals')));
    expect(
      tester.widget<Text>(find.byKey(const Key('order.totals.sum'))).data,
      '5.00 EUR',
    );
  });
}
