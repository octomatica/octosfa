import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show TableInfo;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/orders.dart';
import 'package:sfa/sync/sync_service.dart';

import '../helpers/fake_api.dart';
import '../helpers/orders.dart';
import '../helpers/pull_server.dart';
import '../helpers/sku_config.dart';
import '../helpers/sync_harness.dart';

const sku1 = 'BBBBBBBB-0000-4000-8000-000000000001';
const order1 = 'E1000000-0000-4000-8000-000000000001';

/// Task O.12 (ADR-0131, ADR-0137): the order streams on the phone.
void main() {
  late Directory dir;
  late SyncHarness h;
  late PullServer server;
  late OrderData orders;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_orders_sync_test');
    h = await SyncHarness.create(dir);
    server = PullServer({
      outletsStream: [
        [
          {...outletJson(outletId), 'public_name': 'Corner'},
        ],
      ],
      productsStream: [
        [
          {...productJson(sku1, 'Cola'), 'weight_kg': '0.5', 'vat_rate': '8'},
        ],
      ],
      ...catalogPages(),
      pricesStream: [
        [
          {
            'id': 'F1000000-0000-4000-8000-000000000001',
            'price_list_id': listBase.toUpperCase(),
            'product_id': sku1,
            'price': '4.99',
            'active': true,
          },
        ],
      ],
      stockStream: [
        [
          {
            'id': 'F2000000-0000-4000-8000-000000000001',
            'warehouse_id': warehouseW1,
            'product_id': sku1,
            'quantity': 96,
            'updated_at': '2026-10-16T08:00:00Z',
            'active': true,
          },
        ],
      ],
      productGroupsStream: [
        [
          {
            'id': 'F3000000-0000-4000-8000-000000000001',
            'name': 'Drinks',
            'parent_id': null,
            'sort_index': 1,
            'active': true,
            'product_ids': [sku1],
          },
        ],
      ],
      outletOrderDataStream: [
        [
          outletOrderDataJson(
            outletId.toUpperCase(),
            contracts: [
              contractJson(contractC1.toUpperCase()),
              contractJson(contractC2),
            ],
            closedDays: ['2026-10-20'],
            lastContract: contractC2.toUpperCase(),
            lastWarehouse: warehouseW2,
          ),
        ],
      ],
      ordersStream: [
        [
          orderJson(
            order1,
            outletId: outletId,
            acceptedAt: '2026-10-15T09:00:00Z',
          ),
        ],
      ],
    })..orderSettings = orderSettingsJson();
    h.api.routes[pullPath] = (_, body) => server(body);
    h.api.routes[configPath(1)] = (_, _) =>
        FakeReply(200, jsonDecode(skuConfig()) as Map<String, Object?>);
    orders = OrderData(h.db, FieldData(h.db));
  });

  tearDown(() async {
    expect(h.errors, isEmpty);
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  test('every order stream is asked with the others; records land with ids in '
      'lower case, the catalog and the outlet data become available', () async {
    expect(await orders.catalogReady(), isFalse);
    expect(await orders.outletDataReady(), isFalse);

    await h.sync.sync();

    expect(server.asked.first, containsAll(orderStreams));
    expect(await orders.catalogReady(), isTrue);
    expect(await orders.outletDataReady(), isTrue);
    final catalog = await orders.catalog();
    expect(catalog.priceLists.map((p) => p.name), ['Base', 'Wholesale']);
    expect(catalog.warehouses.map((w) => w.name), ['Main', 'North']);
    final price = await h.db.select(h.db.prices).getSingle();
    expect(
      (price.priceListId, price.productId, price.price),
      (listBase, sku1.toLowerCase(), '4.99'),
    );
    expect((await h.db.select(h.db.stock).getSingle()).quantity, 96);
    final group = await h.db.select(h.db.productGroups).getSingle();
    expect(jsonDecode(group.productIds), [sku1.toLowerCase()]);
    final data = await orders.outletData(outletId);
    expect(data.contracts.map((c) => c.id), [contractC1, contractC2]);
    expect(data.closedDays, ['2026-10-20']);
    expect(data.lastContractId, contractC2);
    expect(data.lastWarehouseId, warehouseW2);
    final order = await h.db.select(h.db.orders).getSingle();
    expect((order.id, order.number), (order1.toLowerCase(), 17));
    // New fields of products and outlets (ADR-0131 p. 1).
    final product = await h.db.select(h.db.products).getSingle();
    expect((product.weightKg, product.vatRate), ('0.5', '8'));
    expect((await h.db.select(h.db.outlets).getSingle()).publicName, 'Corner');
    final settings = await orders.settings();
    expect((settings.enabled, settings.vatRate), (true, '23'));
    expect(settings.timezone, 'Europe/Warsaw');
  });

  test('a new record of an outlet replaces its data whole; an inactive price '
      'and warehouse go (spec R-STORE-2, R-DATA-5)', () async {
    await h.sync.sync();
    server.pages[outletOrderDataStream]!.add([
      outletOrderDataJson(outletId, contracts: [contractJson(contractC2)]),
    ]);
    server.pages[pricesStream]!.add([
      {
        'id': 'F1000000-0000-4000-8000-000000000001',
        'price_list_id': listBase,
        'product_id': sku1,
        'price': '4.99',
        'active': false,
      },
    ]);
    server.pages[warehousesStream]!.add([
      namedJson(warehouseW2, 'North', active: false),
    ]);

    await h.sync.sync();

    final data = await orders.outletData(outletId);
    expect(data.contracts.map((c) => c.id), [contractC2]);
    expect(data.closedDays, isEmpty);
    expect(data.lastContractId, isNull);
    expect(await h.db.select(h.db.prices).get(), isEmpty);
    expect((await orders.catalog()).warehouses.map((w) => w.id), [warehouseW1]);
  });

  test('orders turned off (scope_changed, empty pages): the order data goes, '
      'drafts stay (spec R-DATA-4)', () async {
    await h.sync.sync();
    await orders.openDraft(
      userId: userId,
      projectId: projectId,
      outletId: outletId,
      newId: () => 'draft-1',
    );
    server.orderSettings = orderSettingsJson(enabled: false);
    for (final s in orderStreams) {
      server
        ..scopeChanged.add(s)
        ..pages[s] = [[]];
    }

    await h.sync.sync();

    expect((await orders.settings()).enabled, isFalse);
    for (final table in <TableInfo>[
      h.db.priceLists,
      h.db.warehouses,
      h.db.prices,
      h.db.stock,
      h.db.productGroups,
      h.db.outletOrderData,
      h.db.orders,
    ]) {
      expect(await h.db.select(table).get(), isEmpty);
    }
    expect(await orders.draft(userId, outletId), isNotNull);
  });

  test('the cleanup deletes accepted orders older than 90 days '
      '(ADR-0131 p. 6)', () async {
    server.pages[ordersStream] = [
      [
        orderJson(
          order1,
          outletId: outletId,
          acceptedAt: '2026-07-01T09:00:00Z',
        ),
        orderJson(
          'E1000000-0000-4000-8000-000000000002',
          outletId: outletId,
          acceptedAt: '2026-10-01T09:00:00Z',
        ),
      ],
    ];

    await h.sync.sync();

    expect((await h.db.select(h.db.orders).get()).map((o) => o.id), [
      'e1000000-0000-4000-8000-000000000002',
    ]);
  });
}
