import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/orders.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/orders.dart';

/// Task O.12: what [OrderData] reads for the screens (ADR-0137).
void main() {
  late Directory dir;
  late AppDatabase db;
  late OrderData orders;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_orders_data_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'f8' * 32);
    await seedField(db);
    orders = OrderData(
      db,
      FieldData(db),
      clock: () => DateTime.utc(2026, 11, 11),
    );
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> line(String product, int quantity, {String list = listBase}) =>
      db
          .into(db.orderDraftLines)
          .insert(
            OrderDraftLinesCompanion.insert(
              userId: userId,
              outletId: outletA,
              productId: product,
              quantity: quantity,
              priceListId: list,
              position: quantity,
            ),
          );

  test('settings: none or malformed — orders off', () async {
    expect(await orders.settings(), OrderSettings.off);
    expect(OrderSettings.of({'orders': 'yes'}), OrderSettings.off);
    expect(
      OrderSettings.of({
        'orders': {'enabled': 1},
      }),
      OrderSettings.off,
    );
    expect(OrderSettings.of({'orders': orderSettingsJson()}).timezone, isEmpty);
  });

  test('the entry of an outlet: hidden without the right or a contract; with '
      'a draft — its priced lines and sum in the currency of the config, a '
      'line without a price not counted (spec R-DATA-7)', () async {
    expect(await orders.watchEntry(userId, projectId, outletA).first, isNull);
    await seedOrders(db, outlets: {outletA: outletOrderDataJson(outletA)});
    expect(await orders.watchEntry(userId, projectId, outletB).first, isNull);
    expect(
      await orders.watchEntry(userId, projectId, outletA).first,
      const OrderEntry(),
    );

    await orders.openDraft(
      userId: userId,
      projectId: projectId,
      outletId: outletA,
      newId: () => 'd1',
    );
    for (final (id, vat) in [('s1', null), ('s2', '8'), ('s3', null)]) {
      await db
          .into(db.products)
          .insert(
            ProductsCompanion.insert(
              id: id,
              externalCode: id,
              name: id,
              attributes: '{}',
              active: true,
              vatRate: Value(vat),
            ),
          );
    }
    await db
        .into(db.prices)
        .insert(
          PricesCompanion.insert(
            id: 'p1',
            priceListId: listBase,
            productId: 's1',
            price: '10.00',
          ),
        );
    await db
        .into(db.prices)
        .insert(
          PricesCompanion.insert(
            id: 'p2',
            priceListId: listBase,
            productId: 's2',
            price: '2.50',
          ),
        );
    await line('s1', 3);
    await line('s2', 2);
    await line('s3', 1);

    final entry = await orders.watchEntry(userId, projectId, outletA).first;
    expect(entry!.draft!.id, 'd1');
    expect((entry.lines, entry.total), (2, '35.00'));

    final drafts = await orders.watchDrafts(userId, projectId).first;
    expect(drafts.single.outlet!.name, 'Corner Shop');
    expect((drafts.single.lines, drafts.single.total), (2, '35.00'));
  });

  test('a contract that does not parse is skipped, not the outlet data '
      '(spec R-DATA-6)', () async {
    await putOutletData(db, outletA, {
      ...outletOrderDataJson(outletA),
      'contracts': [
        {'id': 'broken'},
        contractJson(contractC1),
      ],
    });
    final data = await orders.outletData(outletA);
    expect(data.contracts.map((c) => c.id), [contractC1]);
    expect((await orders.outletData(outletB)).contracts, isEmpty);
  });

  group('O.13: lines, totals and the prices seen', () {
    final a = sku(1);
    final b = sku(2);

    setUp(() async {
      await seedOrders(db);
      await putProduct(db, a, 'Aqua', vatRate: '8');
      await putProduct(db, b, 'Cola');
      await putPrice(db, a, listBase, '10.00');
      await putPrice(db, b, listBase, '100.00');
      await putStock(db, a, 5);
      await putDraft(db, outletId: outletA);
    });

    test('saveLines adds new lines last, replaces existing ones in place and '
        'removes those of quantity 0 (spec §9.6)', () async {
      await orders.saveLines(userId, outletA, [
        LineChange(productId: a, quantity: 2, priceListId: listBase),
        LineChange(productId: b, quantity: 1, priceListId: listBase),
      ]);
      await orders.saveLines(userId, outletA, [
        LineChange(
          productId: a,
          quantity: 4,
          priceListId: listWholesale,
          discount: '5',
        ),
      ]);
      var rows = await orders.lines(userId, outletA);
      expect(
        [
          for (final l in rows)
            (l.productId, l.quantity, l.priceListId, l.discount, l.position),
        ],
        [(a, 4, listWholesale, '5', 0), (b, 1, listBase, null, 1)],
      );
      await orders.saveLines(userId, outletA, [
        LineChange(productId: a, quantity: 0, priceListId: listBase),
        LineChange(productId: sku(9), quantity: 0, priceListId: listBase),
      ]);
      rows = await orders.lines(userId, outletA);
      expect([for (final l in rows) l.productId], [b]);
      expect((await orders.draft(userId, outletA))!.pricesSeen, isNotNull);
    });

    test(
      'draftView: stock of the draft warehouse, a missing stock record is 0, '
      'an unavailable line is out of the totals; VAT by the SKU rate or the '
      'project one (spec §10, §11, R-DATA-7)',
      () async {
        await putLine(db, outletId: outletA, product: a, quantity: 3);
        await putLine(
          db,
          outletId: outletA,
          product: b,
          quantity: 1,
          priceList: listWholesale,
          position: 1,
        );
        final view = (await orders.draftView(userId, projectId, outletA))!;
        expect(view.currency, 'EUR');
        expect([for (final l in view.lines) l.stock], [5, 0]);
        expect(
          [for (final l in view.lines) l.group],
          [StockGroup.added, StockGroup.outOfStock],
        );
        expect(view.unavailableLines, 1);
        expect(view.lines.last.totals, isNull);
        // 30.00 with VAT 8%: 2.22.
        expect(view.lines.first.totals!.vat, '2.22');
        expect((view.totals!.lineCount, view.totals!.totalSum), (1, '30.00'));

        await putPrice(db, b, listWholesale, '90.00');
        final again = (await orders.draftView(userId, projectId, outletA))!;
        // 90.00 with the project rate 23%: 16.83.
        expect(again.lines.last.totals!.vat, '16.83');
        expect(again.totals!.totalSum, '120.00');
      },
    );

    test('a price under a price list the phone does not know does not count '
        '(spec R-DATA-6)', () async {
      await putPrice(db, b, 'a1000000-0000-4000-8000-0000000000ff', '1.00');
      await putLine(
        db,
        outletId: outletA,
        product: b,
        quantity: 1,
        priceList: 'a1000000-0000-4000-8000-0000000000ff',
      );
      final view = (await orders.draftView(userId, projectId, outletA))!;
      expect(view.lines.single.unavailable, isTrue);
    });

    test('takePriceChange: true once after the catalog changed the prices of '
        'the lines; not for a draft without lines (spec R-DATA-3)', () async {
      expect(await orders.takePriceChange(userId, outletA), isFalse);
      await putPrice(db, a, listBase, '11.00');
      expect(await orders.takePriceChange(userId, outletA), isFalse);

      await orders.saveLines(userId, outletA, [
        LineChange(productId: a, quantity: 1, priceListId: listBase),
      ]);
      expect(await orders.takePriceChange(userId, outletA), isFalse);
      await putPrice(db, a, listBase, '12.00');
      expect(await orders.takePriceChange(userId, outletA), isTrue);
      expect(await orders.takePriceChange(userId, outletA), isFalse);
      // A price of a SKU not in the draft changes nothing.
      await putPrice(db, b, listBase, '99.00');
      expect(await orders.takePriceChange(userId, outletA), isFalse);
      // A price gone counts as a change.
      await deletePrice(db, a, listBase);
      expect(await orders.takePriceChange(userId, outletA), isTrue);
      expect(await orders.takePriceChange(userId, 'no-such-outlet'), isFalse);
      // The same price written another way is no change: 12.00 and 12.
      await putPrice(db, a, listBase, '12.00');
      expect(await orders.takePriceChange(userId, outletA), isTrue);
      await putPrice(db, a, listBase, '12');
      expect(await orders.takePriceChange(userId, outletA), isFalse);
    });

    test('removeLine and restoreLine put the same line back', () async {
      await orders.saveLines(userId, outletA, [
        LineChange(productId: a, quantity: 2, priceListId: listBase),
        LineChange(productId: b, quantity: 1, priceListId: listBase),
      ]);
      final first = (await orders.lines(userId, outletA)).first;
      await orders.removeLine(userId, outletA, a);
      expect(
        [for (final l in await orders.lines(userId, outletA)) l.productId],
        [b],
      );
      await orders.restoreLine(first);
      expect(await orders.lines(userId, outletA), [
        first,
        isA<OrderDraftLineRow>(),
      ]);
    });
  });
}
