import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/orders.dart';
import 'package:sfa/features/orders/group_tree.dart';
import 'package:sfa/features/orders/order_catalog_bloc.dart';
import 'package:sfa/features/orders/order_snapshot.dart';
import 'package:sfa/features/orders/quantity_form.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/orders.dart';

/// Task O.13: the catalog of a draft, price types and «Quantity» (spec §8, §9; §20 No. 6–8, 11–14,
/// 27, 29).
void main() {
  late Directory dir;
  late AppDatabase db;
  late OrderData orders;
  final now = DateTime.utc(2026, 11, 11, 9);

  final aqua05 = sku(1);
  final aqua15 = sku(2);
  final energy = sku(3);
  final apple = sku(4);
  final orange = sku(5);
  final north = sku(6);

  /// Six SKU, five on the warehouse W1 of the draft (one of them out of stock, one without a
  /// price), and a tree: Drinks › Water › Still, Drinks › Juice, Snacks.
  Future<void> seedCatalog({
    Map<String, Object?>? settings,
    List<Map<String, Object?>> rules = const [],
    String priceList = listBase,
  }) async {
    await seedOrders(
      db,
      orders: settings,
      outlets: {
        outletA: outletOrderDataJson(
          outletA,
          contracts: [contractJson(contractC1, rules: rules)],
        ),
      },
    );
    await putProduct(db, aqua05, 'aqua Mineral 0.5');
    await putProduct(db, aqua15, 'Aqua Mineral 1.5');
    await putProduct(db, energy, 'Energy Up');
    await putProduct(db, apple, 'Juice apple');
    await putProduct(db, orange, 'juice orange');
    await putProduct(db, north, 'Northern water');
    await putPrice(db, aqua05, listBase, '2.49');
    await putPrice(db, aqua05, listWholesale, '2.20');
    await putPrice(db, aqua15, listBase, '3.99');
    await putPrice(db, energy, listBase, '4.59');
    await putPrice(db, apple, listBase, '6.99');
    await putPrice(db, apple, listWholesale, '6.50');
    await putPrice(db, north, listBase, '1.00');
    await putStock(db, aqua05, 5);
    await putStock(db, aqua15, 3);
    await putStock(db, energy, 0);
    await putStock(db, apple, 30);
    await putStock(db, orange, 18);
    await putStock(db, north, 50, warehouse: warehouseW2);
    await putGroup(db, groupDrinks, 'Drinks', sortIndex: 1);
    await putGroup(
      db,
      groupWater,
      'Water',
      parent: groupDrinks,
      sortIndex: 2,
      products: [aqua05, aqua15],
    );
    await putGroup(
      db,
      groupStill,
      'Still',
      parent: groupWater,
      products: [aqua15],
    );
    await putGroup(
      db,
      groupJuice,
      'Juice',
      parent: groupDrinks,
      sortIndex: 1,
      products: [apple, orange],
    );
    await putGroup(db, groupSnacks, 'Snacks', products: [energy]);
    await putDraft(db, outletId: outletA, priceList: priceList);
  }

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_order_catalog_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c3' * 32);
    await seedField(db);
    orders = OrderData(db, FieldData(db), clock: () => now);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<OrderCatalogBloc> open() async {
    final bloc = OrderCatalogBloc(
      orders: orders,
      outlet: FieldData(db).outlet,
      userId: userId,
      projectId: projectId,
      outletId: outletA,
      clock: () => now,
    )..add(const CatalogOpened());
    await bloc.stream.firstWhere((s) => s.stage != CatalogStage.loading);
    return bloc;
  }

  Future<OrderSnapshot> snapshot() => OrderSnapshot.load(
    orders,
    FieldData(db).outlet,
    userId: userId,
    projectId: projectId,
    outletId: outletA,
    now: now,
  );

  Future<CatalogItem> item(String id) async =>
      (await orders.catalogItems(warehouseW1)).firstWhere((i) => i.id == id);

  List<String> names(OrderCatalogState s) => [
    for (final i in s.visible) i.product.name,
  ];

  test('No. 11: only SKU with a stock record on the warehouse of the draft, by '
      'name, case ignored', () async {
    await seedCatalog();
    final bloc = await open();
    expect(bloc.state.stage, CatalogStage.ready);
    expect(names(bloc.state), [
      'aqua Mineral 0.5',
      'Aqua Mineral 1.5',
      'Energy Up',
      'Juice apple',
      'juice orange',
    ]);
    // Stock 0 is listed; a SKU without a price too (spec §9.3 p. 1, 4).
    expect(bloc.state.visible.firstWhere((i) => i.id == energy).stock, 0);
    expect(
      bloc.state.visible.firstWhere((i) => i.id == orange).prices,
      isEmpty,
    );
    await bloc.close();
  });

  test(
    'a SKU deactivated on the server leaves the catalog (spec R-DATA-5)',
    () async {
      await seedCatalog();
      await putProduct(db, aqua15, 'Aqua Mineral 1.5', active: false);
      final bloc = await open();
      expect(names(bloc.state), isNot(contains('Aqua Mineral 1.5')));
      await bloc.close();
    },
  );

  test(
    'No. 12: tapping a SKU out of stock says «Product out of stock» and does '
    'not pick it',
    () async {
      await seedCatalog();
      final bloc = await open();
      bloc.add(ProductTapped(energy));
      final s = await bloc.stream.firstWhere((s) => s.outOfStock == 1);
      expect(s.selected, isEmpty);
      bloc.add(ProductTapped(aqua05));
      expect(
        (await bloc.stream.firstWhere((s) => s.selected.isNotEmpty)).selected,
        {aqua05},
      );
      bloc.add(ProductTapped(aqua05));
      expect(
        (await bloc.stream.firstWhere((s) => s.selected.isEmpty)).selected,
        isEmpty,
      );
      await bloc.close();
    },
  );

  test('No. 13: A with stock 5 and B with stock 3 picked: quantity 4 fails, '
      'at most 3', () async {
    await seedCatalog();
    final bloc = await open();
    bloc
      ..add(ProductTapped(aqua05))
      ..add(ProductTapped(aqua15));
    final s = await bloc.stream.firstWhere((s) => s.selected.length == 2);
    final form = s.snapshot.form(s.picked);
    expect(form.max, 3);
    expect(form.tooHigh(4), isTrue);
    expect(form.tooHigh(3), isFalse);
    expect(form.initialQuantity, isNull);
    await bloc.close();
  });

  test(
    'No. 14: a checked parent shows the SKU of it and all its descendants; '
    'unchecking a child makes the parent partial and leaves it out',
    () async {
      await seedCatalog();
      final bloc = await open();
      final tree = bloc.state.tree;
      var checked = tree.toggle({}, groupDrinks);
      expect(checked, {groupDrinks, groupWater, groupStill, groupJuice});
      expect(tree.chosen(checked), 1);
      bloc.add(GroupsApplied(checked));
      var s = await bloc.stream.firstWhere((s) => s.groups.isNotEmpty);
      expect(names(s), [
        'aqua Mineral 0.5',
        'Aqua Mineral 1.5',
        'Juice apple',
        'juice orange',
      ]);

      checked = tree.toggle(checked, groupWater);
      expect(tree.check(checked, groupDrinks), GroupCheck.partial);
      expect(tree.check(checked, groupWater), GroupCheck.none);
      expect(tree.check(checked, groupJuice), GroupCheck.full);
      expect(tree.chosen(checked), 1);
      bloc.add(GroupsApplied(checked));
      s = await bloc.stream.firstWhere((s) => s.groups.length == 1);
      expect(names(s), ['Juice apple', 'juice orange']);
      await bloc.close();
    },
  );

  test('the tree: siblings by sort index, those without one last by name; a '
      'child checked under an unchecked parent shows partial', () async {
    await seedCatalog();
    await putGroup(db, 'f9', 'Bakery');
    final tree = GroupTree(await orders.productGroups());
    expect(
      [for (final e in tree.entries) (e.group.name, e.depth)],
      [
        ('Drinks', 0),
        ('Juice', 1),
        ('Water', 1),
        ('Still', 2),
        ('Bakery', 0),
        ('Snacks', 0),
      ],
    );
    final checked = tree.toggle({}, groupStill);
    expect(tree.check(checked, groupWater), GroupCheck.partial);
    expect(tree.check(checked, groupDrinks), GroupCheck.partial);
    expect(tree.chosen(checked), 1);
    expect(tree.count(groupDrinks, await orders.catalogItems(warehouseW1)), 4);
  });

  test('search, «Hide out of stock» and groups go together; «Reset» clears the '
      'filters; picks stay while hidden (spec §9.3–§9.5)', () async {
    await seedCatalog();
    final bloc = await open();
    bloc.add(ProductTapped(aqua05));
    await bloc.stream.firstWhere((s) => s.selected.isNotEmpty);
    bloc.add(const SearchTyped('JUICE'));
    final s = await bloc.stream.firstWhere((s) => s.query.isNotEmpty);
    expect(names(s), ['Juice apple', 'juice orange']);
    expect(s.selected, {aqua05});

    bloc.add(const SearchTyped(''));
    await bloc.stream.firstWhere((s) => s.query.isEmpty);
    bloc.add(const HideOutOfStockToggled());
    var next = await bloc.stream.firstWhere((s) => s.hideOutOfStock);
    expect(names(next), isNot(contains('Energy Up')));
    expect(next.filtersActive, isTrue);
    bloc.add(GroupsApplied({groupSnacks}));
    next = await bloc.stream.firstWhere((s) => s.groups.isNotEmpty);
    expect(next.visible, isEmpty);
    bloc.add(const FiltersReset());
    next = await bloc.stream.firstWhere((s) => !s.filtersActive);
    expect(next.visible, hasLength(5));

    // The code finds a SKU too (spec §9.5 «МОЖЕТ»).
    bloc.add(const SearchTyped('c-004'));
    next = await bloc.stream.firstWhere((s) => s.query.startsWith('c-'));
    expect(names(next), ['Juice apple']);
    await bloc.close();
  });

  test(
    '«Select all» picks only the SKU shown with stock (spec §9.6)',
    () async {
      await seedCatalog();
      final bloc = await open();
      bloc.add(GroupsApplied({groupWater, groupStill, groupSnacks}));
      await bloc.stream.firstWhere((s) => s.groups.isNotEmpty);
      bloc.add(const SelectAllTapped());
      final s = await bloc.stream.firstWhere((s) => s.selected.isNotEmpty);
      expect(s.selected, {aqua05, aqua15});
      await bloc.close();
    },
  );

  test('saving «Quantity» stores the lines with the resolved price type and '
      'clears the pick; totals cover the whole order', () async {
    await seedCatalog();
    final bloc = await open();
    bloc
      ..add(ProductTapped(aqua05))
      ..add(ProductTapped(apple));
    var s = await bloc.stream.firstWhere((s) => s.selected.length == 2);
    final form = s.snapshot.form(s.picked);
    bloc.add(
      CatalogLinesSaved(
        form.changes(
          quantity: 2,
          discount: null,
          discountChanged: false,
          priceList: null,
        ),
      ),
    );
    s = await bloc.stream.firstWhere(
      (s) => s.selected.isEmpty && (s.snapshot.view?.lines.length ?? 0) == 2,
    );
    final lines = await orders.lines(userId, outletA);
    expect(
      [for (final l in lines) (l.productId, l.quantity, l.priceListId)],
      [(aqua05, 2, listBase), (apple, 2, listBase)],
    );
    final totals = s.snapshot.view!.totals!;
    expect(totals.lineCount, 2);
    expect(totals.totalQuantity, 4);
    expect(totals.totalSum, '18.96');
    await bloc.close();
  });

  test('No. 6: a contract rule «group G → P» and X in G priced under P: the '
      'line of X takes P', () async {
    await seedCatalog(
      rules: [ruleJson(group: groupJuice, priceList: listWholesale)],
    );
    final s = await snapshot();
    expect(s.pick(await item(apple)).resolved, listWholesale);
    // A SKU outside G keeps the price type of the draft.
    expect(s.pick(await item(aqua05)).resolved, listBase);
    // Only direct links count: Drinks is an ancestor of Juice.
    await putOutletData(
      db,
      outletA,
      outletOrderDataJson(
        outletA,
        contracts: [
          contractJson(
            contractC1,
            rules: [ruleJson(group: groupDrinks, priceList: listWholesale)],
          ),
        ],
      ),
    );
    expect((await snapshot()).pick(await item(apple)).resolved, listBase);
  });

  test('No. 7: «product X → P» and «group G → Q» with X in G: the line of X '
      'takes P', () async {
    await seedCatalog(
      priceList: listWholesale,
      rules: [
        ruleJson(product: apple, priceList: listBase),
        ruleJson(group: groupJuice, priceList: listWholesale),
      ],
    );
    expect((await snapshot()).pick(await item(apple)).resolved, listBase);
  });

  test('No. 8: X without a price under the resolved type cannot be added; a '
      'batch with it is refused whole', () async {
    await seedCatalog();
    final s = await snapshot();
    final form = s.form([
      s.pick(await item(aqua05)),
      s.pick(await item(orange)),
    ]);
    expect(form.unresolvable, isTrue);
    expect(s.form([s.pick(await item(aqua05))]).unresolvable, isFalse);
  });

  test('No. 27: a line of 10 with stock 4 opens with 10; 8 passes, 11 does '
      'not', () async {
    await seedCatalog();
    await putStock(db, apple, 4);
    await putLine(db, outletId: outletA, product: apple, quantity: 10);
    final s = await snapshot();
    final form = s.form([s.pick(await item(apple))]);
    expect(form.initialQuantity, 10);
    expect(form.max, 10);
    expect(form.tooHigh(10), isFalse);
    expect(form.tooHigh(8), isFalse);
    expect(form.tooHigh(11), isTrue);
  });

  test('No. 29: a line with a price type picked by hand opens with it picked '
      '(allow_price_list_edit on)', () async {
    await seedCatalog(settings: orderSettingsJson(allowPriceListEdit: true));
    await putLine(
      db,
      outletId: outletA,
      product: apple,
      quantity: 2,
      priceList: listWholesale,
    );
    final s = await snapshot();
    final form = s.form([s.pick(await item(apple))]);
    expect(form.initialPriceList, listWholesale);
    expect([for (final p in form.options) p.id], [listBase, listWholesale]);
    // Several SKU: only price types each of them has.
    final both = s.form([
      s.pick(await item(apple)),
      s.pick(await item(aqua15)),
    ]);
    expect([for (final p in both.options) p.id], [listBase]);
    expect(both.initialPriceList, listBase);
    expect(both.unresolvable, isFalse);
  });

  test('an unavailable line takes its price type anew (spec §8)', () async {
    await seedCatalog(
      rules: [ruleJson(group: groupJuice, priceList: listWholesale)],
    );
    await putLine(
      db,
      outletId: outletA,
      product: aqua15,
      quantity: 1,
      priceList: listWholesale,
    );
    final s = await snapshot();
    expect(s.line(aqua15)!.unavailable, isTrue);
    expect(s.pick(await item(aqua15)).resolved, listBase);
  });

  test('a batch keeps the discount of each line unless one is typed; one '
      'product always takes the typed one (spec §9.6)', () async {
    await seedCatalog(settings: orderSettingsJson(discountEdit: true));
    await putLine(
      db,
      outletId: outletA,
      product: aqua05,
      quantity: 2,
      discount: '5',
    );
    await putLine(
      db,
      outletId: outletA,
      product: apple,
      quantity: 2,
      discount: '10',
      position: 1,
    );
    final s = await snapshot();
    final batch = s.form([
      s.pick(await item(aqua05)),
      s.pick(await item(apple)),
    ]);
    expect(batch.initialDiscount, isNull);
    List<String?> discounts(QuantityForm f, String? d, bool changed) => [
      for (final c in f.changes(
        quantity: 3,
        discount: d,
        discountChanged: changed,
        priceList: null,
      ))
        c.discount,
    ];
    expect(discounts(batch, null, false), ['5', '10']);
    expect(discounts(batch, '7.5', true), ['7.5', '7.5']);
    final one = s.form([s.pick(await item(aqua05))]);
    expect(one.initialDiscount, '5');
    expect(discounts(one, null, false), [null]);
    // 2.49 × 0.95 = 2.37 (2.3655 rounded) × 3.
    expect(
      one.preview(
        quantity: 3,
        discount: '5',
        discountChanged: false,
        priceList: null,
      ),
      '7.11',
    );
  });

  test('quantity 0 removes the lines in the order and adds nothing (spec '
      '§9.6)', () async {
    await seedCatalog();
    await putLine(db, outletId: outletA, product: aqua05, quantity: 2);
    final s = await snapshot();
    final form = s.form([
      s.pick(await item(aqua05)),
      s.pick(await item(apple)),
    ]);
    final changes = form.changes(
      quantity: 0,
      discount: null,
      discountChanged: false,
      priceList: null,
    );
    expect([for (final c in changes) c.productId], [aqua05]);
    await orders.saveLines(userId, outletA, changes);
    expect(await orders.lines(userId, outletA), isEmpty);
  });

  test('before the first sync of the catalog the catalog is not available '
      '(spec R-DATA-2)', () async {
    await seedOrders(db, catalogReady: false);
    await putDraft(db, outletId: outletA);
    final bloc = await open();
    expect(bloc.state.stage, CatalogStage.unavailable);
    await bloc.close();
  });

  test('No. 8 with allow_price_list_edit on: NONE by spec §8 refuses the SKU '
      'even with a price under another type; no price type in common refuses '
      'the batch', () async {
    final only = sku(7);
    await seedCatalog(
      settings: orderSettingsJson(allowPriceListEdit: true),
      rules: [ruleJson(product: sku(8), priceList: listWholesale)],
    );
    await putProduct(db, only, 'Wholesale only');
    await putPrice(db, only, listWholesale, '1.00');
    await putStock(db, only, 10);
    await putProduct(db, sku(8), 'Ruled');
    await putPrice(db, sku(8), listWholesale, '2.00');
    await putStock(db, sku(8), 10);
    final s = await snapshot();
    // NONE: the price type of the draft (Base) has no price, no rule applies.
    final none = s.form([s.pick(await item(only))]);
    expect(none.items.single.resolved, isNull);
    expect([for (final p in none.options) p.id], [listWholesale]);
    expect(none.unresolvable, isTrue);
    // Each resolved, but no price list in common: Wholesale (rule) and Base.
    final apart = s.form([
      s.pick(await item(sku(8))),
      s.pick(await item(aqua15)),
    ]);
    expect(
      [for (final i in apart.items) i.resolved],
      [listWholesale, listBase],
    );
    expect(apart.options, isEmpty);
    expect(apart.unresolvable, isTrue);
    // Resolved apart but with a list in common: the order's one first.
    final common = s.form([
      s.pick(await item(sku(8))),
      s.pick(await item(aqua05)),
    ]);
    expect(common.unresolvable, isFalse);
    expect(common.initialPriceList, isNull);
    expect([for (final p in common.options) p.id], [listWholesale]);
  });
}
