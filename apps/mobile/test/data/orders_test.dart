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
}
