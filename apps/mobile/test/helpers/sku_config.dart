import 'dart:convert';

import 'package:drift/drift.dart' show Value;
import 'package:sfa/data/db/database.dart';

/// SKU of [skuConfig] (task 2.11): UUIDs in upper case, as a server may send them.
const skuCola = 'AAAAAAAA-0000-4000-8000-0000000000C1';
const skuFanta = 'AAAAAAAA-0000-4000-8000-0000000000C2';
const skuJuice = 'AAAAAAAA-0000-4000-8000-0000000000C3';
const skuOld = 'AAAAAAAA-0000-4000-8000-0000000000C4';
const skuChips = 'AAAAAAAA-0000-4000-8000-0000000000C5';

const coreList = 'BBBBBBBB-0000-4000-8000-0000000000A1';
const promoList = 'BBBBBBBB-0000-4000-8000-0000000000A2';

/// A config of task 2.11 (ADR-0033):
/// - `shelf` — chain A only (`applies_to`), a single block and two per_product blocks: `core` over
///   the matrix list `core` with the filter «brand X», whose question `price` shows only for the
///   category drinks; `promo` over the static list `promo`, visible only at `channel = super`;
/// - `audit` — everywhere, single block only;
/// - `planned` — not outside the plan.
///
/// [onlyShelf] leaves `shelf` alone.
String skuConfig({
  int version = 1,
  String coreListKey = 'core',
  bool onlyShelf = false,
}) => jsonEncode({
  'schema_version': 1,
  'config_version': version,
  'published_at': '2026-10-20T00:00:00Z',
  'currency': 'PLN',
  'templates': [
    {
      'key': 'shelf',
      'title': 'Shelf check',
      'allow_unplanned': true,
      'applies_to': {'attr': 'chain', 'op': 'eq', 'value': 'A'},
      'blocks': [
        {
          'key': 'main',
          'title': 'Main',
          'repeat': {'mode': 'single'},
          'questions': [
            {'key': 'clean', 'type': 'boolean', 'label': 'Clean?'},
          ],
        },
        {
          'key': 'core',
          'title': 'Core',
          'repeat': {
            'mode': 'per_product',
            'product_list': coreListKey,
            'product_filter': {
              'product_attr': 'brand',
              'op': 'eq',
              'value': 'X',
            },
          },
          'questions': [
            {'key': 'on_shelf', 'type': 'boolean', 'label': 'On shelf?'},
            {
              'key': 'price',
              'type': 'money',
              'label': 'Price',
              'visible_if': {
                'product_attr': 'category',
                'op': 'eq',
                'value': 'drinks',
              },
            },
          ],
        },
        {
          'key': 'promo',
          'title': 'Promo',
          'visible_if': {'attr': 'channel', 'op': 'eq', 'value': 'super'},
          'repeat': {'mode': 'per_product', 'product_list': 'promo'},
          'questions': [
            {'key': 'promo_on', 'type': 'boolean', 'label': 'Promo on?'},
          ],
        },
      ],
    },
    if (!onlyShelf) ...[
      {
        'key': 'audit',
        'title': 'Audit',
        'allow_unplanned': true,
        'blocks': [
          {
            'key': 'audit_main',
            'title': 'Main',
            'repeat': {'mode': 'single'},
            'questions': [
              {'key': 'ok', 'type': 'boolean', 'label': 'OK?'},
            ],
          },
        ],
      },
      {
        'key': 'planned',
        'title': 'Planned',
        'allow_unplanned': false,
        'blocks': [
          {
            'key': 'planned_main',
            'title': 'Main',
            'repeat': {'mode': 'single'},
            'questions': [
              {'key': 'ok2', 'type': 'boolean', 'label': 'OK?'},
            ],
          },
        ],
      },
    ],
  ],
});

/// SKU records of the stream `products` (ADR-0031 p. 2).
Map<String, Object?> productJson(
  String id,
  String name, {
  String? brand = 'X',
  String? category = 'drinks',
  Map<String, String> attributes = const {},
  bool active = true,
}) => {
  'id': id,
  'external_code': 'SKU-${id.substring(id.length - 2)}',
  'name': name,
  'brand': brand,
  'category': category,
  'attributes': attributes,
  'weight_kg': '0.000',
  'vat_rate': null,
  'active': active,
};

/// The SKU of [skuConfig]: in the matrix of outlet [outlet] — Cola, Fanta (no category), Old
/// (inactive) and Chips (brand Y); in the static list `promo` — Juice and Cola.
List<Map<String, Object?>> skuProducts() => [
  productJson(skuFanta, 'Fanta', category: null),
  productJson(skuCola, 'Cola', attributes: {'size': '0.5'}),
  productJson(skuJuice, 'Juice', category: 'juice'),
  productJson(skuOld, 'Old', active: false),
  productJson(skuChips, 'Chips', brand: 'Y', category: 'snacks'),
];

Map<String, Object?> listJson(
  String id,
  String key,
  String kind, {
  List<String> productIds = const [],
  bool active = true,
}) => {
  'id': id,
  'key': key,
  'name': 'List $key',
  'kind': kind,
  'active': active,
  'product_ids': productIds,
};

List<Map<String, Object?>> skuLists() => [
  listJson(coreList, 'core', 'matrix'),
  listJson(promoList, 'promo', 'static', productIds: [skuJuice, skuCola]),
];

Map<String, Object?> assortmentJson(
  String outlet,
  String product, {
  bool active = true,
}) => {
  'id': 'cccccccc-0000-4000-8000-${product.substring(product.length - 12)}',
  'list_id': coreList,
  'outlet_id': outlet,
  'product_id': product,
  'active': active,
};

List<Map<String, Object?>> skuAssortment(String outlet) => [
  for (final p in [skuCola, skuFanta, skuOld, skuChips])
    assortmentJson(outlet, p),
];

/// The SKU data of [skuConfig] as a complete pull of config [version] leaves it.
Future<void> seedSku(
  AppDatabase db,
  String outlet, {
  int? version = 1,
  bool promoActive = true,
}) async {
  for (final p in skuProducts()) {
    await db
        .into(db.products)
        .insert(
          ProductsCompanion.insert(
            id: (p['id']! as String).toLowerCase(),
            externalCode: p['external_code']! as String,
            name: p['name']! as String,
            brand: Value(p['brand'] as String?),
            category: Value(p['category'] as String?),
            attributes: jsonEncode(p['attributes']),
            active: p['active']! as bool,
          ),
        );
  }
  for (final l in skuLists()) {
    await db
        .into(db.productLists)
        .insert(
          ProductListsCompanion.insert(
            id: (l['id']! as String).toLowerCase(),
            key: l['key']! as String,
            name: l['name']! as String,
            kind: l['kind']! as String,
            active: l['key'] == 'promo' ? promoActive : true,
            productIds: jsonEncode([
              for (final id in l['product_ids']! as List) '$id'.toLowerCase(),
            ]),
          ),
        );
  }
  for (final a in skuAssortment(outlet)) {
    await db
        .into(db.outletAssortment)
        .insert(
          OutletAssortmentCompanion.insert(
            id: (a['id']! as String).toLowerCase(),
            listId: (a['list_id']! as String).toLowerCase(),
            outletId: outlet,
            productId: (a['product_id']! as String).toLowerCase(),
          ),
        );
  }
  if (version != null) {
    await db
        .into(db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.skuComplete,
            value: Value('$version'),
          ),
        );
  }
}
