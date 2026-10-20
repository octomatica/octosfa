import 'dart:convert';

import 'package:drift/drift.dart' show Value;
import 'package:sfa/data/db/database.dart';

/// A config of task 2.13 (RFC-4 «Блок по SKU», S2-5): the template `shelf` with the per_product
/// block `avail` over the static list `core` and a single block `after`. In `avail`: `on_shelf`
/// (yes/no, required), then at «Yes» `price` (required) and `shelf_photo` (optional, up to 2), at
/// «No» `reason` (required).
String productBlockConfig({bool required = false}) => jsonEncode({
  'schema_version': 1,
  'config_version': 1,
  'published_at': '2026-10-20T00:00:00Z',
  'currency': 'PLN',
  'templates': [
    {
      'key': 'shelf',
      'title': 'Shelf check',
      'allow_unplanned': true,
      'blocks': [
        {
          'key': 'avail',
          'title': 'Availability',
          'required': required,
          'repeat': {'mode': 'per_product', 'product_list': 'core'},
          'questions': [
            {
              'key': 'on_shelf',
              'type': 'boolean',
              'label': 'On shelf',
              'required': true,
            },
            {
              'key': 'price',
              'type': 'money',
              'label': 'Price',
              'required': true,
              'min': '0.01',
              'visible_if': {'q': 'on_shelf', 'op': 'eq', 'value': true},
            },
            {
              'key': 'shelf_photo',
              'type': 'photo',
              'label': 'Shelf photo',
              'max_count': 2,
              'visible_if': {'q': 'on_shelf', 'op': 'eq', 'value': true},
            },
            {
              'key': 'reason',
              'type': 'select',
              'label': 'Reason',
              'required': true,
              'options': [
                {'key': 'no_stock', 'label': 'No stock'},
                {'key': 'delisted', 'label': 'Delisted'},
              ],
              'visible_if': {'q': 'on_shelf', 'op': 'eq', 'value': false},
            },
          ],
        },
        {
          'key': 'after',
          'title': 'After',
          'repeat': {'mode': 'single'},
          'questions': [
            {'key': 'note', 'type': 'text', 'label': 'Note'},
          ],
        },
      ],
    },
  ],
});

/// The id of SKU number [i] (from 1).
String productId(int i) =>
    '00000000-0000-4000-8000-${i.toString().padLeft(12, '0')}';

const _categories = ['bakery', 'dairy', 'drinks', 'snacks'];

/// [n] active SKU in the static list `core`, pulled to the end for config 1: «Product 001» … with
/// codes `SKU-001` …, brands Alpha and Beta in turn, four categories in blocks of n / 4. Sets
/// the flag «Mark the rest» to [markRest].
Future<void> seedProducts(AppDatabase db, int n, {bool markRest = true}) async {
  final ids = [for (var i = 1; i <= n; i++) productId(i)];
  await db.batch((b) {
    for (var i = 1; i <= n; i++) {
      final number = i.toString().padLeft(3, '0');
      b.insert(
        db.products,
        ProductsCompanion.insert(
          id: productId(i),
          externalCode: 'SKU-$number',
          name: 'Product $number',
          brand: Value(i.isOdd ? 'Alpha' : 'Beta'),
          category: Value(_categories[(i - 1) * _categories.length ~/ n]),
          attributes: jsonEncode({'volume': '0.5 l'}),
          active: true,
        ),
      );
    }
    b.insert(
      db.productLists,
      ProductListsCompanion.insert(
        id: 'bbbbbbbb-0000-4000-8000-000000000001',
        key: 'core',
        name: 'Core',
        kind: 'static',
        active: true,
        productIds: jsonEncode(ids),
      ),
    );
    for (final (key, value) in [
      (SyncState.skuComplete, '1'),
      (SyncState.settings, jsonEncode({'mark_rest_on_shelf': markRest})),
    ]) {
      b.insert(
        db.syncState,
        SyncStateCompanion.insert(key: key, value: Value(value)),
      );
    }
  });
}
