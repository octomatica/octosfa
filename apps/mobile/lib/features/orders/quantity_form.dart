import 'dart:math' as math;

import 'package:sfa_config/sfa_config.dart' show TotalsLine, orderTotals;

import '../../data/db/database.dart';
import '../../data/orders.dart';

/// A product the quantity is set for (spec §9.6): its catalog item, its line if it is in the order,
/// and the price list spec §8 gives it.
class PickItem {
  const PickItem({required this.item, this.line, this.resolved});

  final CatalogItem item;
  final OrderDraftLineRow? line;

  /// The price list of the line while it has a price under it, else the resolved one; null — none.
  final String? resolved;

  String get id => item.id;
}

/// The rules of «Quantity» for [items] (spec §9.6, §8, §11): the limit, what is prefilled, the
/// price lists to choose from, the preview and the changes to store. Shared by the catalog and the
/// draft screen; no widgets.
class QuantityForm {
  QuantityForm({
    required this.items,
    required this.draft,
    required this.settings,
    required this.priceLists,
    required this.currency,
  });

  final List<PickItem> items;
  final OrderDraftRow draft;
  final OrderSettings settings;

  /// Price lists of the catalog, by name.
  final List<PriceListRow> priceLists;
  final String currency;

  bool get single => items.length == 1;

  /// The highest quantity (spec §9.6): for each product the larger of its stock and its current
  /// quantity, the smallest of those. Out of stock a line may keep or lower its quantity.
  int get max => items
      .map((i) => math.max(i.item.stock, i.line?.quantity ?? 0))
      .reduce(math.min);

  /// The quantity typed is too high (spec §20 No. 13, No. 27).
  bool tooHigh(int quantity) => quantity > max;

  /// Prefilled when exactly one product is edited.
  int? get initialQuantity => single ? items.single.line?.quantity : null;

  /// Prefilled when exactly one product is edited, while the project lets set discounts.
  String? get initialDiscount =>
      single && settings.discountEdit ? items.single.line?.discount : null;

  /// Price lists every product has a price under, by name; the choice while the project lets
  /// change price types (spec §9.6).
  List<PriceListRow> get options => [
    for (final p in priceLists)
      if (items.every((i) => i.item.prices.containsKey(p.id))) p,
  ];

  /// The price list chosen first: the common one of the products, else that of the order (spec
  /// §9.6); null — nothing to start from.
  String? get initialPriceList {
    final ids = options.map((p) => p.id).toSet();
    final common = items.map((i) => i.resolved).toSet();
    if (common.length == 1 && ids.contains(common.single)) return common.single;
    return ids.contains(draft.priceListId) ? draft.priceListId : null;
  }

  /// No price type can be found for the products (spec §8 «NONE»): the batch is refused with «Could
  /// not determine the price type…». A product with NONE cannot be added even while the project
  /// lets change price types (ADR-0138 p. 4); with that right the products also need a price list
  /// in common.
  bool get unresolvable =>
      items.any((i) => i.resolved == null) ||
      (settings.allowPriceListEdit && options.isEmpty);

  /// The product that sets [max], for the hint: the first with the smallest limit.
  PickItem get limiting => items.reduce(
    (a, b) =>
        math.max(b.item.stock, b.line?.quantity ?? 0) <
            math.max(a.item.stock, a.line?.quantity ?? 0)
        ? b
        : a,
  );

  /// The limit is the stock of [limiting], not a quantity already above it.
  bool get limitedByStock =>
      limiting.item.stock >= (limiting.line?.quantity ?? 0);

  /// The price list of [item] when saved with [chosen] (the pick, while it may be changed).
  String? priceListFor(PickItem item, String? chosen) =>
      settings.allowPriceListEdit ? chosen : item.resolved;

  /// The discount of [item] when saved (spec §9.6): [typed] (canonical, null — none) when the
  /// project lets set discounts and one product is edited or the discount was changed
  /// ([discountChanged]); otherwise the line keeps its own.
  String? discountFor(PickItem item, String? typed, bool discountChanged) =>
      settings.discountEdit && (single || discountChanged)
      ? typed
      : item.line?.discount;

  /// The lines to store (spec §9.6 «При сохранении»); quantity 0 removes those in the order and
  /// leaves the others alone.
  List<LineChange> changes({
    required int quantity,
    required String? discount,
    required bool discountChanged,
    required String? priceList,
  }) => [
    for (final i in items)
      if (quantity > 0 || i.line != null)
        LineChange(
          productId: i.id,
          quantity: quantity,
          priceListId: priceListFor(i, priceList) ?? i.line?.priceListId ?? '',
          discount: discountFor(i, discount, discountChanged),
        ),
  ];

  /// The sum of the products being edited after discounts (spec §9.6 «Предпросмотр», §11.2), or
  /// null when it cannot be told yet (no quantity or price type).
  String? preview({
    required int? quantity,
    required String? discount,
    required bool discountChanged,
    required String? priceList,
  }) {
    if (quantity == null) return null;
    final lines = <TotalsLine>[];
    for (final i in items) {
      final list = priceListFor(i, priceList);
      final price = list == null ? null : i.item.prices[list];
      if (price == null) return null;
      if (quantity == 0) continue;
      lines.add(
        TotalsLine(
          quantity: quantity,
          price: price,
          discount: settings.discountEdit
              ? discountFor(i, discount, discountChanged)
              : null,
          vatRate: i.item.product.vatRate,
          weightKg: i.item.product.weightKg,
        ),
      );
    }
    try {
      return orderTotals(
        currency: currency,
        vatRate: settings.vatRate ?? '0',
        orderDiscount: settings.discountEdit ? draft.discount : null,
        lines: lines,
      ).totalSum;
    } on RangeError {
      return null;
    }
  }
}
