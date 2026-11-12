import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/orders.dart';

// Order data of tests (RFC-7, ADR-0131): JSON records of the order streams and the same data put
// straight into the database, as a finished sync leaves it.

const contractC1 = 'c1000000-0000-4000-8000-000000000001';
const contractC2 = 'c1000000-0000-4000-8000-000000000002';
const listBase = 'a1000000-0000-4000-8000-000000000001';
const listWholesale = 'a1000000-0000-4000-8000-000000000002';
const warehouseW1 = 'b1000000-0000-4000-8000-000000000001';
const warehouseW2 = 'b1000000-0000-4000-8000-000000000002';

Map<String, Object?> orderSettingsJson({
  bool enabled = true,
  bool allowPriceListEdit = false,
  bool allowWarehouseEdit = true,
  bool discountEdit = false,
  bool deliveryTypeEnabled = false,
  bool promoEnabled = false,
  String? vatRate = '23',
}) => {
  'enabled': enabled,
  'allow_price_list_edit': allowPriceListEdit,
  'allow_warehouse_edit': allowWarehouseEdit,
  'discount_edit': discountEdit,
  'delivery_type_enabled': deliveryTypeEnabled,
  'promo_enabled': promoEnabled,
  'vat_rate': vatRate,
};

Map<String, Object?> contractJson(
  String id, {
  String? name,
  bool active = true,
  String priceList = listBase,
  String? warehouse = warehouseW1,
  List<Map<String, Object?>> rules = const [],
}) => {
  'id': id,
  'name': name ?? 'Contract ${id.substring(id.length - 1)}',
  'active': active,
  'counterparty_id': 'd1000000-0000-4000-8000-000000000001',
  'counterparty_name': 'Corner Shop LLC',
  'price_list_id': priceList,
  'warehouse_id': warehouse,
  'price_rules': rules,
};

Map<String, Object?> outletOrderDataJson(
  String outletId, {
  List<Map<String, Object?>>? contracts,
  List<Map<String, Object?>> promos = const [],
  List<String> closedDays = const [],
  String? lastContract,
  String? lastWarehouse,
}) => {
  'outlet_id': outletId,
  'contracts': contracts ?? [contractJson(contractC1)],
  'promos': promos,
  'closed_days': closedDays,
  'last_contract_id': lastContract,
  'last_warehouse_id': lastWarehouse,
};

Map<String, Object?> namedJson(String id, String name, {bool active = true}) =>
    {'id': id, 'name': name, 'active': active};

/// The catalog streams of a pull: two price lists, two warehouses.
Map<String, List<List<Map<String, Object?>>>> catalogPages() => {
  'product_groups': [<Map<String, Object?>>[]],
  'price_lists': [
    [namedJson(listBase, 'Base'), namedJson(listWholesale, 'Wholesale')],
  ],
  'prices': [<Map<String, Object?>>[]],
  'warehouses': [
    [namedJson(warehouseW1, 'Main'), namedJson(warehouseW2, 'North')],
  ],
  'stock': [<Map<String, Object?>>[]],
};

/// The stored `settings` of a pull with [orders] and the project zone [timezone].
String storedSettings(Map<String, Object?> orders, {String? timezone}) =>
    jsonEncode({'timezone': timezone ?? 'Europe/Warsaw', 'orders': orders});

/// Orders on the phone as a finished sync leaves them: [orders] settings, the catalog of
/// [catalogPages], outlet data of [outlets] and the order streams pulled to the end ([ready]).
Future<void> seedOrders(
  AppDatabase db, {
  Map<String, Object?>? orders,
  String? timezone,
  Map<String, Map<String, Object?>> outlets = const {},
  bool catalogReady = true,
  bool outletDataReady = true,
}) async {
  await db
      .into(db.syncState)
      .insertOnConflictUpdate(
        SyncStateCompanion.insert(
          key: SyncState.settings,
          value: Value(
            storedSettings(orders ?? orderSettingsJson(), timezone: timezone),
          ),
        ),
      );
  for (final l in catalogPages()['price_lists']!.single) {
    await db
        .into(db.priceLists)
        .insertOnConflictUpdate(
          PriceListsCompanion.insert(
            id: l['id']! as String,
            name: l['name']! as String,
          ),
        );
  }
  for (final w in catalogPages()['warehouses']!.single) {
    await db
        .into(db.warehouses)
        .insertOnConflictUpdate(
          WarehousesCompanion.insert(
            id: w['id']! as String,
            name: w['name']! as String,
          ),
        );
  }
  for (final MapEntry(key: id, value: data) in outlets.entries) {
    await putOutletData(db, id, data);
  }
  Future<void> cursor(String stream) => db
      .into(db.syncState)
      .insertOnConflictUpdate(
        SyncStateCompanion.insert(
          key: SyncState.cursor(stream),
          value: Value('$stream:1'),
        ),
      );
  if (catalogReady) {
    for (final s in orderCatalogStreams) {
      await cursor(s);
    }
  }
  if (outletDataReady) await cursor(outletOrderDataStream);
}

/// Replaces the order data of [outletId] as a record of the stream does.
Future<void> putOutletData(
  AppDatabase db,
  String outletId,
  Map<String, Object?> data,
) => db
    .into(db.outletOrderData)
    .insertOnConflictUpdate(
      OutletOrderDataCompanion.insert(
        outletId: outletId,
        contracts: jsonEncode(data['contracts']),
        promos: jsonEncode(data['promos']),
        closedDays: jsonEncode(data['closed_days']),
        lastContractId: Value(data['last_contract_id'] as String?),
        lastWarehouseId: Value(data['last_warehouse_id'] as String?),
      ),
    );

/// The stored order settings changed by a pull.
Future<void> setOrderSettings(
  AppDatabase db,
  Map<String, Object?> orders, {
  String? timezone,
}) => db
    .into(db.syncState)
    .insertOnConflictUpdate(
      SyncStateCompanion.insert(
        key: SyncState.settings,
        value: Value(storedSettings(orders, timezone: timezone)),
      ),
    );

Map<String, Object?> orderJson(
  String id, {
  required String outletId,
  int number = 17,
  String? visitId,
  String total = '120.00',
  String acceptedAt = '2026-11-11T09:30:00Z',
}) => {
  'id': id,
  'number': number,
  'outlet_id': outletId,
  'visit_id': visitId,
  'contract_id': contractC1,
  'warehouse_id': warehouseW1,
  'price_list_id': listBase,
  'delivery_date': '2026-11-13',
  'delivery_method': null,
  'promo_id': null,
  'promo_participation': false,
  'discount_percent': null,
  'comment': null,
  'currency': 'PLN',
  'line_count': 1,
  'total_quantity': 2,
  'total_sum': total,
  'total_vat': '22.44',
  'total_weight_kg': '1',
  'device_total_sum': total,
  'prices_changed': false,
  'created_on_device_at': '2026-11-11T09:00:00Z',
  'accepted_at': acceptedAt,
  'status': 'accepted',
  'final_lines_at': null,
  'lines': [
    {
      'product_id': 'bbbbbbbb-0000-4000-8000-000000000001',
      'quantity': 2,
      'price_list_id': listBase,
      'discount_percent': null,
      'unit_price': '60.00',
      'discounted_unit_price': '60.00',
      'line_sum': total,
      'vat_rate': '23',
      'vat': '22.44',
      'weight_kg': '0.5',
    },
  ],
  'final_lines': <Object?>[],
};

/// Orders whose writes of a draft fail, as a full disk does.
class FailingOrders extends OrderData {
  FailingOrders(super.db, super.field, {super.clock});

  /// Writes fail from now on; off — they are stored (the prefill on opening, say).
  bool failing = false;

  @override
  Future<void> updateDraft(
    String userId,
    String outletId,
    OrderDraftsCompanion changes,
  ) => failing
      ? Future.error(const FileSystemException('disk full'))
      : super.updateDraft(userId, outletId, changes);
}

// The catalog of O.13 tests (spec §9): SKU, prices, stock and groups as the order streams leave
// them, and a draft with complete details.

const groupDrinks = 'f1000000-0000-4000-8000-000000000001';
const groupWater = 'f1000000-0000-4000-8000-000000000002';
const groupJuice = 'f1000000-0000-4000-8000-000000000003';
const groupStill = 'f1000000-0000-4000-8000-000000000004';
const groupSnacks = 'f1000000-0000-4000-8000-000000000005';

/// SKU id number [n].
String sku(int n) => 'e1000000-0000-4000-8000-${'$n'.padLeft(12, '0')}';

Future<void> putProduct(
  AppDatabase db,
  String id,
  String name, {
  String? code,
  String? vatRate,
  String weightKg = '0.5',
  bool active = true,
}) => db
    .into(db.products)
    .insertOnConflictUpdate(
      ProductsCompanion.insert(
        id: id,
        externalCode: code ?? 'C-${id.substring(id.length - 3)}',
        name: name,
        attributes: '{}',
        active: active,
        weightKg: Value(weightKg),
        vatRate: Value(vatRate),
      ),
    );

Future<void> putPrice(
  AppDatabase db,
  String product,
  String priceList,
  String price,
) => db
    .into(db.prices)
    .insertOnConflictUpdate(
      PricesCompanion.insert(
        id: '$product/$priceList',
        priceListId: priceList,
        productId: product,
        price: price,
      ),
    );

Future<void> deletePrice(AppDatabase db, String product, String priceList) =>
    (db.delete(
      db.prices,
    )..where((p) => p.id.equals('$product/$priceList'))).go();

Future<void> putStock(
  AppDatabase db,
  String product,
  int quantity, {
  String warehouse = warehouseW1,
}) => db
    .into(db.stock)
    .insertOnConflictUpdate(
      StockCompanion.insert(
        id: '$warehouse/$product',
        warehouseId: warehouse,
        productId: product,
        quantity: quantity,
        updatedAt: DateTime.utc(2026, 11, 11),
      ),
    );

Future<void> putGroup(
  AppDatabase db,
  String id,
  String name, {
  String? parent,
  int? sortIndex,
  List<String> products = const [],
}) => db
    .into(db.productGroups)
    .insertOnConflictUpdate(
      ProductGroupsCompanion.insert(
        id: id,
        name: name,
        parentId: Value(parent),
        sortIndex: Value(sortIndex),
        productIds: jsonEncode(products),
      ),
    );

/// A draft of [outletId] with complete details: contract [contract], warehouse, price list and a
/// delivery date the day after the tests' «today», 11 November 2026.
Future<void> putDraft(
  AppDatabase db, {
  required String outletId,
  String userId = '11111111-1111-4111-8111-111111111111',
  String projectId = '22222222-2222-4222-8222-222222222222',
  String contract = contractC1,
  String warehouse = warehouseW1,
  String priceList = listBase,
  String deliveryDate = '2026-11-13',
  String? discount,
}) => db
    .into(db.orderDrafts)
    .insertOnConflictUpdate(
      OrderDraftsCompanion.insert(
        userId: userId,
        outletId: outletId,
        id: 'draft-$outletId',
        projectId: projectId,
        contractId: Value(contract),
        warehouseId: Value(warehouse),
        priceListId: Value(priceList),
        deliveryDate: Value(deliveryDate),
        discount: Value(discount),
        createdAt: DateTime.utc(2026, 11, 11),
        updatedAt: DateTime.utc(2026, 11, 11),
      ),
    );

Future<void> putLine(
  AppDatabase db, {
  required String outletId,
  required String product,
  required int quantity,
  String userId = '11111111-1111-4111-8111-111111111111',
  String priceList = listBase,
  String? discount,
  int position = 0,
}) => db
    .into(db.orderDraftLines)
    .insertOnConflictUpdate(
      OrderDraftLinesCompanion.insert(
        userId: userId,
        outletId: outletId,
        productId: product,
        quantity: quantity,
        priceListId: priceList,
        discount: Value(discount),
        position: position,
      ),
    );

/// A contract with individual prices `price_rules` (spec §8).
Map<String, Object?> ruleJson({
  String? product,
  String? group,
  required String priceList,
}) => {'product_id': product, 'group_id': group, 'price_list_id': priceList};
