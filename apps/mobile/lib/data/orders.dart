import 'dart:async';
import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:sfa_config/sfa_config.dart'
    show
        LineTotals,
        OrderTotals,
        PriceRule,
        TotalsLine,
        checkDeliveryDate,
        orderTotals,
        resolvePriceList;

import '../api/generated/models/sync_contract.dart';
import '../api/generated/models/sync_contract_price_rule.dart';
import '../api/generated/models/sync_order.dart';
import '../api/generated/models/sync_order_settings.dart';
import '../api/generated/models/sync_promo.dart';
import 'db/database.dart';
import 'field_data.dart';

/// The order settings of the user from the last pull (`settings.orders` and `settings.timezone`,
/// ADR-0131 p. 2), applied when they are used (spec §4).
class OrderSettings {
  const OrderSettings({
    this.enabled = false,
    this.allowPriceListEdit = false,
    this.allowWarehouseEdit = true,
    this.discountEdit = false,
    this.deliveryTypeEnabled = false,
    this.promoEnabled = false,
    this.vatRate,
    this.timezone = '',
  });

  /// Before the first pull, or a malformed one: orders off.
  static const off = OrderSettings();

  /// Parsed from the stored `settings` of the pull.
  static OrderSettings of(Map<String, Object?> settings) {
    final orders = settings['orders'];
    final timezone = settings['timezone'];
    if (orders is! Map<String, Object?>) return off;
    try {
      final o = SyncOrderSettings.fromJson(orders);
      return OrderSettings(
        enabled: o.enabled,
        allowPriceListEdit: o.allowPriceListEdit,
        allowWarehouseEdit: o.allowWarehouseEdit,
        discountEdit: o.discountEdit,
        deliveryTypeEnabled: o.deliveryTypeEnabled,
        promoEnabled: o.promoEnabled,
        vatRate: o.vatRate,
        timezone: timezone is String ? timezone : '',
      );
    } on Object {
      return off;
    }
  }

  /// The user may create orders: the project has them on and the user's membership allows it
  /// (ADR-0131 p. 2). The tab and the buttons follow it.
  final bool enabled;
  final bool allowPriceListEdit;
  final bool allowWarehouseEdit;
  final bool discountEdit;
  final bool deliveryTypeEnabled;
  final bool promoEnabled;

  /// VAT rate of the project, %; a SKU's own rate wins (ADR-0127 p. 5).
  final String? vatRate;

  /// IANA zone of the project: «today» of an order (ADR-0127 p. 6); empty — the phone's own.
  final String timezone;

  @override
  bool operator ==(Object other) =>
      other is OrderSettings &&
      other.enabled == enabled &&
      other.allowPriceListEdit == allowPriceListEdit &&
      other.allowWarehouseEdit == allowWarehouseEdit &&
      other.discountEdit == discountEdit &&
      other.deliveryTypeEnabled == deliveryTypeEnabled &&
      other.promoEnabled == promoEnabled &&
      other.vatRate == vatRate &&
      other.timezone == timezone;

  @override
  int get hashCode => Object.hash(
    enabled,
    allowPriceListEdit,
    allowWarehouseEdit,
    discountEdit,
    deliveryTypeEnabled,
    promoEnabled,
    vatRate,
    timezone,
  );
}

/// The order data of an outlet as stored (stream `outlet_order_data`).
class OutletOrderInfo {
  const OutletOrderInfo({
    this.contracts = const [],
    this.promos = const [],
    this.closedDays = const [],
    this.lastContractId,
    this.lastWarehouseId,
  });

  /// Contracts in the order of the picker, inactive ones too.
  final List<SyncContract> contracts;
  final List<SyncPromo> promos;

  /// `YYYY-MM-DD`.
  final List<String> closedDays;
  final String? lastContractId;
  final String? lastWarehouseId;

  List<SyncContract> get activeContracts =>
      contracts.where((c) => c.active).toList();

  /// Promotions running on [today] (`YYYY-MM-DD`): one of them may be chosen (spec §7).
  List<SyncPromo> promosOn(String today) => [
    for (final p in promos)
      if (p.startsOn.compareTo(today) <= 0 && p.endsOn.compareTo(today) >= 0) p,
  ];

  static OutletOrderInfo of(OutletOrderDataRow row) => OutletOrderInfo(
    contracts: _list(row.contracts, SyncContract.fromJson),
    promos: _list(row.promos, SyncPromo.fromJson),
    closedDays: [
      for (final d in _decodeList(row.closedDays))
        if (d is String) d,
    ],
    lastContractId: row.lastContractId,
    lastWarehouseId: row.lastWarehouseId,
  );
}

List<Object?> _decodeList(String json) {
  try {
    final value = jsonDecode(json);
    return value is List ? value : const [];
  } on FormatException {
    return const [];
  }
}

/// The records of a stored JSON array; a malformed one is skipped, not the whole list (spec
/// R-DATA-6).
List<T> _list<T>(String json, T Function(Map<String, Object?>) parse) => [
  for (final item in _decodeList(json))
    if (item is Map<String, Object?>)
      if (_tryParse(item, parse) case final T value) value,
];

T? _tryParse<T>(Map<String, Object?> item, T Function(Map<String, Object?>) p) {
  try {
    return p(item);
  } on Object {
    return null;
  }
}

/// What the catalog and outlet data say about the draft's choices (spec §5.3, §5.4).
class OrderCatalog {
  const OrderCatalog({this.priceLists = const [], this.warehouses = const []});

  /// By name.
  final List<PriceListRow> priceLists;
  final List<WarehouseRow> warehouses;

  List<String> get priceListIds => [for (final p in priceLists) p.id];
  List<String> get warehouseIds => [for (final w in warehouses) w.id];
}

/// The details of [draft] are complete (spec §6.3): contract, warehouse, price list, delivery
/// date, and the way of delivery only while [settings] has it on. A past date still counts as set.
bool detailsComplete(OrderDraftRow draft, OrderSettings settings) =>
    draft.contractId != null &&
    draft.warehouseId != null &&
    draft.priceListId != null &&
    draft.deliveryDate != null &&
    (!settings.deliveryTypeEnabled ||
        DeliveryMethod.of(draft.deliveryMethod) != null);

/// [draft] can be sent (spec §6.3): complete details, at least one line, none unavailable, and a
/// delivery date the server takes on [today] of the project (not past, not a closed day).
bool draftSendable(
  OrderDraftRow draft,
  OrderSettings settings, {
  required String today,
  required List<String> closedDays,
  required int lines,
  int unavailableLines = 0,
}) =>
    detailsComplete(draft, settings) &&
    lines > 0 &&
    unavailableLines == 0 &&
    checkDeliveryDate(draft.deliveryDate!, today, closedDays) == null;

/// Longest comment of an order: `OrderUploadInput.comment.maxLength` of `contracts/openapi/mobile.yaml`.
const orderCommentMaxLength = 10000;

/// The button of an outlet's order in its card and in a visit (RFC-4 «Заказы» «Вход»).
class OrderEntry {
  const OrderEntry({this.draft, this.lines = 0, this.total, this.currency});

  /// The draft of the outlet; null — «Create order».
  final OrderDraftRow? draft;

  /// Lines of the draft with a price (spec R-DATA-7: unavailable ones are not counted).
  final int lines;

  /// Sum of the draft in [currency]; null — not known (no config yet).
  final String? total;

  /// Currency of the project, that of the current config (RFC-7 «Настройки проекта»); the
  /// stream follows the config, so a config of the first sync shows the sum.
  final String? currency;

  @override
  bool operator ==(Object other) =>
      other is OrderEntry &&
      other.draft == draft &&
      other.lines == lines &&
      other.total == total &&
      other.currency == currency;

  @override
  int get hashCode => Object.hash(draft, lines, total, currency);
}

/// A draft in the «Orders» tab: the draft, its outlet and what it adds up to.
class DraftSummary {
  const DraftSummary(
    this.draft,
    this.outlet,
    this.lines,
    this.total,
    this.currency,
  );

  final OrderDraftRow draft;

  /// Null if the outlet is no longer on the phone: the draft still stays (spec §6.4).
  final OutletRow? outlet;
  final int lines;
  final String? total;

  /// Currency of the project (see [OrderEntry.currency]).
  final String? currency;

  /// The last refusal of the server, while the draft is «Rejected».
  OrderRefusal? get refusal => OrderRefusal.of(draft);
}

/// An accepted order: its number and sum (stream `orders`).
class AcceptedOrder {
  const AcceptedOrder(this.number, this.totalSum, this.currency);

  final int number;
  final String totalSum;
  final String currency;
}

/// A product of the catalog as an order sees it (spec §9.2): the SKU, its stock on the warehouse of
/// the draft, the groups it is linked to directly and its prices by price list.
class CatalogItem {
  const CatalogItem({
    required this.product,
    required this.stock,
    this.groups = const [],
    this.prices = const {},
  });

  final ProductRow product;

  /// Units on the warehouse of the draft; 0 also without a stock record (spec R-DATA-7).
  final int stock;

  /// Groups the SKU is linked to directly (spec §8: ancestors do not count).
  final List<String> groups;

  /// Price, VAT included, by price list; only price lists the phone knows (spec R-DATA-6).
  final Map<String, String> prices;

  String get id => product.id;
}

/// Where a line of the draft is on the draft screen by the stock of the warehouse (spec §10).
enum StockGroup {
  /// Stock > 0 and the quantity fits.
  added,

  /// Stock > 0 but less than the quantity.
  partial,

  /// No stock (no stock record counts as 0, spec R-DATA-7).
  outOfStock;

  static StockGroup of(int quantity, int stock) => stock <= 0
      ? outOfStock
      : quantity <= stock
      ? added
      : partial;
}

/// A line of a draft with what the current catalog says about it.
class DraftLine {
  const DraftLine(this.line, this.item, this.totals);

  final OrderDraftLineRow line;

  /// The SKU in the catalog; null — it is gone (spec R-DATA-7).
  final CatalogItem? item;

  /// The sums of the line; null — the line is unavailable.
  final LineTotals? totals;

  String get productId => line.productId;
  int get stock => item?.stock ?? 0;

  /// Unit price, without discount, under the price list of the line; null — none.
  String? get price => item?.prices[line.priceListId];

  /// The SKU is gone, has no price under the price list of the line (spec R-DATA-7), or its record
  /// does not parse (R-DATA-6): no sums, not in the totals, the draft cannot be sent.
  bool get unavailable => price == null || totals == null;

  StockGroup get group => StockGroup.of(line.quantity, stock);
}

/// A draft with its lines and totals by the current catalog (spec §10, §11).
class DraftView {
  const DraftView({
    required this.draft,
    required this.lines,
    required this.totals,
    required this.currency,
  });

  final OrderDraftRow draft;

  /// In the order of adding.
  final List<DraftLine> lines;

  /// Null — the data does not add up (a malformed record, spec R-DATA-6).
  final OrderTotals? totals;

  /// Currency of the project, that of the current config; null — no config yet.
  final String? currency;

  int get unavailableLines => lines.where((l) => l.unavailable).length;
}

/// A change of one line from «Quantity» (spec §9.6): [quantity] 0 removes the line.
class LineChange {
  const LineChange({
    required this.productId,
    required this.quantity,
    required this.priceListId,
    this.discount,
  });

  final String productId;
  final int quantity;
  final String priceListId;

  /// Canonical, %; null — none.
  final String? discount;
}

/// The totals of [lines] by the current catalog with `orderTotals` of `sfa_config` (spec §11):
/// an unavailable line is not in them (R-DATA-7); discounts count only while [settings] has
/// `discount_edit` on. A line whose record does not parse is unavailable alone (spec R-DATA-6);
/// null — the settings or the order discount do not parse, every line is unavailable.
OrderTotals? draftTotals(
  List<(OrderDraftLineRow, CatalogItem?)> lines,
  OrderDraftRow draft,
  OrderSettings settings,
  String currency,
) {
  OrderTotals totals(List<TotalsLine> input) => orderTotals(
    currency: currency,
    vatRate: settings.vatRate ?? '0',
    orderDiscount: settings.discountEdit ? draft.discount : null,
    lines: input,
  );
  final input = <TotalsLine>[];
  for (final (line, item) in lines) {
    final full = TotalsLine(
      quantity: line.quantity,
      price: item?.prices[line.priceListId],
      discount: settings.discountEdit ? line.discount : null,
      vatRate: item?.product.vatRate,
      weightKg: item?.product.weightKg ?? '0',
    );
    try {
      totals([full]);
      input.add(full);
    } on RangeError {
      // A record that does not parse makes only its line unavailable (spec R-DATA-6).
      input.add(
        TotalsLine(
          quantity: line.quantity > 0 ? line.quantity : 1,
          price: null,
          weightKg: '0',
        ),
      );
    }
  }
  try {
    return totals(input);
  } on RangeError {
    return null;
  }
}

/// The individual prices of [contract] for `resolvePriceList` (spec §8).
List<PriceRule> priceRules(SyncContract? contract) => [
  for (final r in contract?.priceRules ?? const <SyncContractPriceRule>[])
    PriceRule(
      product: r.productId?.toLowerCase(),
      group: r.groupId?.toLowerCase(),
      priceList: r.priceListId.toLowerCase(),
    ),
];

/// The price list of [item] in the draft (spec §8): that of its [line] while the line has a price
/// under it, otherwise resolved by the contract rules from the price list of the draft; null —
/// none (spec «NONE»).
String? priceListOf(
  CatalogItem item,
  OrderDraftLineRow? line,
  OrderDraftRow draft,
  List<PriceRule> rules,
) {
  if (line != null && item.prices.containsKey(line.priceListId)) {
    return line.priceListId;
  }
  return resolvePriceList(
    product: item.id,
    groups: item.groups,
    base: draft.priceListId,
    rules: rules,
    pricedIn: item.prices.keys.toList(),
  );
}

/// What the worker saw of the prices of [lines]: compared with the stored `prices_seen` of the
/// draft (spec R-DATA-3, ADR-0138 p. 6).
String linePrices(
  Iterable<OrderDraftLineRow> lines,
  Map<String, CatalogItem> items,
) {
  final sorted = lines.toList()
    ..sort((a, b) => a.productId.compareTo(b.productId));
  return jsonEncode([
    for (final l in sorted)
      [
        l.productId,
        l.priceListId,
        _number(items[l.productId]?.prices[l.priceListId]),
      ],
  ]);
}

/// [price] without trailing zeros after the point: `2.50` and `2.5` are one price.
String? _number(String? price) => price == null || !price.contains('.')
    ? price
    : price.replaceFirst(RegExp(r'\.?0+$'), '');

/// One cause of a refusal (`OrderFieldError` of the API, ADR-0132 p. 4): the field, the product of
/// the line it names (from the frozen body), and the reason.
class RefusalCause {
  const RefusalCause({required this.field, this.productId, required this.code});

  final String field;

  /// The SKU of the line the server named; null — a field of the order.
  final String? productId;
  final String code;

  Map<String, Object?> toJson() => {
    'field': field,
    'product_id': productId,
    'code': code,
  };
}

/// The last refusal of an order as the phone keeps it (`order_drafts.rejection`, ADR-0139 p. 4):
/// the top code — one of `OrderRejected.code`, `orders_not_allowed` (403), `conflict` (409) or
/// `validation` for a body the schema refused (400) — and its causes by field and line.
class OrderRefusal {
  const OrderRefusal(this.code, [this.causes = const []]);

  final String code;
  final List<RefusalCause> causes;

  /// The refusal of a «Rejected» [draft]; null — none, or a stored value that does not parse.
  static OrderRefusal? of(OrderDraftRow draft) {
    if (draft.status != OrderDraftStatus.rejected) return null;
    final json = draft.rejection;
    if (json == null) return const OrderRefusal('unknown');
    try {
      final value = jsonDecode(json) as Map<String, Object?>;
      return OrderRefusal(value['code']! as String, [
        for (final c in value['causes']! as List<Object?>)
          if (c is Map<String, Object?>)
            RefusalCause(
              field: c['field']! as String,
              productId: c['product_id'] as String?,
              code: c['code']! as String,
            ),
      ]);
    } on Object {
      return const OrderRefusal('unknown');
    }
  }

  /// Causes about fields of the order, not lines.
  List<RefusalCause> get fieldCauses => [
    for (final c in causes)
      if (c.productId == null) c,
  ];

  /// The causes about the line of [productId].
  List<RefusalCause> lineCauses(String productId) => [
    for (final c in causes)
      if (c.productId == productId) c,
  ];

  String toJson() => jsonEncode({
    'code': code,
    'causes': [for (final c in causes) c.toJson()],
  });
}

/// An accepted order of the stream `orders` (or the answer to its `PUT`) with its outlet, for the
/// «Sent» list and the order screen (spec §13.2, §13.3).
class SentOrder {
  const SentOrder(this.order, this.outlet);

  final SyncOrder order;

  /// Null if the outlet is no longer on the phone.
  final OutletRow? outlet;
}

/// The lines a sent order shows (spec §13.3): the final lines of the accounting system when there
/// are any, otherwise those of the pre-order; prices are with the discount, not applied again.
class SentLine {
  const SentLine({
    required this.productId,
    required this.quantity,
    required this.unitPrice,
    required this.sum,
    required this.vat,
    required this.weightKg,
    this.discount,
  });

  final String productId;
  final int quantity;

  /// Unit price, the discount already in it.
  final String unitPrice;
  final String sum;
  final String vat;
  final String weightKg;

  /// The discount of the line, %; null — none.
  final String? discount;

  static List<SentLine> of(SyncOrder order) => order.finalLines.isNotEmpty
      ? [
          for (final l in order.finalLines)
            SentLine(
              productId: l.productId.toLowerCase(),
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              sum: l.lineSum,
              vat: l.vat,
              weightKg: l.weightKg,
              discount: l.discountPercent,
            ),
        ]
      : [
          for (final l in order.lines)
            SentLine(
              productId: l.productId.toLowerCase(),
              quantity: l.quantity,
              unitPrice: l.discountedUnitPrice,
              sum: l.lineSum,
              vat: l.vat,
              weightKg: l.weightKg,
              discount: l.discountPercent,
            ),
        ];
}

/// The totals of [lines] (spec §13.3): pieces, sum, VAT and weight, added up exactly as decimals.
({int quantity, String sum, String vat, String weightKg}) sentTotals(
  List<SentLine> lines,
) => (
  quantity: lines.fold(0, (n, l) => n + l.quantity),
  sum: addDecimals([for (final l in lines) l.sum]),
  vat: addDecimals([for (final l in lines) l.vat]),
  weightKg: addDecimals([for (final l in lines) l.weightKg]),
);

final _decimal = RegExp(r'^(-?)([0-9]+)(?:\.([0-9]+))?$');

/// The exact sum of decimal strings of the API; a value that does not parse counts as 0.
String addDecimals(Iterable<String> values) {
  var scale = 0;
  final parsed = <(BigInt, int)>[];
  for (final v in values) {
    final m = _decimal.firstMatch(v.trim());
    if (m == null) continue;
    final fraction = m[3] ?? '';
    final units = BigInt.parse('${m[2]}$fraction');
    parsed.add((m[1] == '-' ? -units : units, fraction.length));
    if (fraction.length > scale) scale = fraction.length;
  }
  var total = BigInt.zero;
  for (final (units, s) in parsed) {
    total += units * BigInt.from(10).pow(scale - s);
  }
  final negative = total.isNegative;
  final digits = total.abs().toString().padLeft(scale + 1, '0');
  final whole = digits.substring(0, digits.length - scale);
  final fraction = digits.substring(digits.length - scale);
  return '${negative ? '-' : ''}$whole${scale == 0 ? '' : '.$fraction'}';
}

/// [amount] of the API (`numeric(18,4)`, `113.7600`) with [digits] after the point, rounded half
/// away from zero: the server already rounded money to the currency, so only zeros go.
String decimalDigits(String amount, int digits) {
  final m = _decimal.firstMatch(amount.trim());
  if (m == null) return amount;
  final fraction = m[3] ?? '';
  var units = BigInt.parse('${m[2]}$fraction');
  final scale = fraction.length;
  if (scale > digits) {
    final div = BigInt.from(10).pow(scale - digits);
    units = (units * BigInt.two + div) ~/ (div * BigInt.two);
  } else {
    units *= BigInt.from(10).pow(digits - scale);
  }
  final text = units.toString().padLeft(digits + 1, '0');
  final whole = text.substring(0, text.length - digits);
  final rest = text.substring(text.length - digits);
  return '${m[1]}$whole${digits == 0 ? '' : '.$rest'}';
}

/// [amount] without trailing zeros after the point (a weight: `62.400` → `62.4`).
String trimDecimal(String amount) =>
    !amount.contains('.') ? amount : amount.replaceFirst(RegExp(r'\.?0+$'), '');

/// Orders on the phone (RFC-7 «Черновик и отправка на телефоне», ADR-0137): the settings, the
/// catalog and outlet data of the order streams, drafts. Streams follow every write, the sync's
/// included.
class OrderData {
  OrderData(this._db, this._field, {DateTime Function()? clock})
    : _clock = clock ?? DateTime.now;

  final AppDatabase _db;
  final FieldData _field;
  final DateTime Function() _clock;

  /// A stream of [load], again after every write to [tables].
  Stream<T> _watch<T>(Iterable<TableInfo> tables, Future<T> Function() load) =>
      Stream.multi((controller) {
        StreamSubscription<Object?>? updates;
        var closed = false;
        Future<void> emit() async {
          final value = await load();
          if (!closed) controller.add(value);
        }

        unawaited(emit());
        updates = _db
            .tableUpdates(TableUpdateQuery.onAllTables(tables))
            .listen((_) => unawaited(emit()));
        controller.onCancel = () {
          closed = true;
          return updates?.cancel();
        };
      });

  Future<Map<String, Object?>> _storedSettings() async {
    final row = await (_db.select(
      _db.syncState,
    )..where((s) => s.key.equals(SyncState.settings))).getSingleOrNull();
    final json = row?.value;
    if (json == null) return const {};
    try {
      final value = jsonDecode(json);
      return value is Map<String, Object?> ? value : const {};
    } on FormatException {
      return const {};
    }
  }

  Future<OrderSettings> settings() async =>
      OrderSettings.of(await _storedSettings());

  Stream<OrderSettings> watchSettings() =>
      (_db.select(_db.syncState)
            ..where((s) => s.key.equals(SyncState.settings)))
          .watchSingleOrNull()
          .asyncMap((_) => settings())
          .distinct();

  /// Each of [streams] reached its last page once and is not fetched from the start now: their
  /// data is on the phone (RFC-7 «Синхронизация вниз»: «not available» is «the first sync of the
  /// order streams is not finished»).
  Future<bool> _streamsReady(List<String> streams) async {
    final keys = [
      for (final s in streams) ...[SyncState.cursor(s), SyncState.fullFetch(s)],
    ];
    final rows = {
      for (final r in await (_db.select(
        _db.syncState,
      )..where((s) => s.key.isIn(keys))).get())
        r.key: r.value,
    };
    return streams.every(
      (s) =>
          rows[SyncState.cursor(s)] != null &&
          rows[SyncState.fullFetch(s)] == null,
    );
  }

  /// The catalog is on the phone (spec R-DATA-2).
  Future<bool> catalogReady() => _streamsReady(orderCatalogStreams);

  /// The order data of outlets is on the phone (spec R-STORE-1).
  Future<bool> outletDataReady() =>
      _streamsReady(const [outletOrderDataStream]);

  /// Price lists and warehouses by name.
  Future<OrderCatalog> catalog() async => OrderCatalog(
    priceLists: await (_db.select(
      _db.priceLists,
    )..orderBy([(p) => OrderingTerm.asc(p.name)])).get(),
    warehouses: await (_db.select(
      _db.warehouses,
    )..orderBy([(w) => OrderingTerm.asc(w.name)])).get(),
  );

  /// The order data of [outletId]; an outlet without a record has none of it.
  Future<OutletOrderInfo> outletData(String outletId) async {
    final row = await (_db.select(
      _db.outletOrderData,
    )..where((d) => d.outletId.equals(outletId))).getSingleOrNull();
    return row == null ? const OutletOrderInfo() : OutletOrderInfo.of(row);
  }

  /// Everything «Details» of a draft reads, again after every change of it.
  Stream<void> watchDetailsSources() => _watch([
    _db.syncState,
    _db.priceLists,
    _db.warehouses,
    _db.outletOrderData,
    _db.orderDrafts,
    _db.orderDraftLines,
  ], () async {});

  Future<OrderDraftRow?> draft(String userId, String outletId) =>
      (_db.select(_db.orderDrafts)..where(
            (d) => d.userId.equals(userId) & d.outletId.equals(outletId),
          ))
          .getSingleOrNull();

  /// The draft of [outletId], created empty the first time (spec §6.2): one per outlet, not tied
  /// to a visit (§3.2). Opened from a visit in progress ([visitId]), the draft remembers it for
  /// `visit_id` of the send (ADR-0137 p. 4).
  Future<OrderDraftRow> openDraft({
    required String userId,
    required String projectId,
    required String outletId,
    required String Function() newId,
    String? visitId,
  }) => _db.transaction(() async {
    final existing = await draft(userId, outletId);
    final now = _clock().toUtc();
    if (existing == null) {
      await _db
          .into(_db.orderDrafts)
          .insert(
            OrderDraftsCompanion.insert(
              userId: userId,
              outletId: outletId,
              id: newId(),
              projectId: projectId,
              visitId: Value(visitId),
              createdAt: now,
              updatedAt: now,
            ),
          );
    } else if (visitId != null && existing.visitId != visitId) {
      await _update(
        userId,
        outletId,
        OrderDraftsCompanion(visitId: Value(visitId)),
      );
    }
    return (await draft(userId, outletId))!;
  });

  /// Stores [changes] of the draft at once (spec §7: every change is kept).
  Future<void> updateDraft(
    String userId,
    String outletId,
    OrderDraftsCompanion changes,
  ) => _update(userId, outletId, changes);

  Future<void> _update(
    String userId,
    String outletId,
    OrderDraftsCompanion changes,
  ) =>
      (_db.update(_db.orderDrafts)..where(
            (d) => d.userId.equals(userId) & d.outletId.equals(outletId),
          ))
          .write(changes.copyWith(updatedAt: Value(_clock().toUtc())));

  Future<List<OrderDraftLineRow>> lines(String userId, String outletId) =>
      (_db.select(_db.orderDraftLines)
            ..where(
              (l) => l.userId.equals(userId) & l.outletId.equals(outletId),
            )
            ..orderBy([(l) => OrderingTerm.asc(l.position)]))
          .get();

  /// Lines with a price and the sum of [lines] by the current catalog (spec §11, R-DATA-7); the sum
  /// is null without a config, whose currency it is in.
  Future<(int, String?)> _sum(
    List<OrderDraftLineRow> lines,
    OrderDraftRow draft,
    OrderSettings settings,
    String? currency,
  ) async {
    if (lines.isEmpty) return (0, currency == null ? null : _zero(currency));
    final items = await _items({for (final l in lines) l.productId});
    final totals = draftTotals(
      [for (final l in lines) (l, items[l.productId])],
      draft,
      settings,
      currency ?? '',
    );
    if (totals == null) return (0, null);
    return (totals.lineCount, currency == null ? null : totals.totalSum);
  }

  String _zero(String currency) => orderTotals(
    currency: currency,
    vatRate: '0',
    orderDiscount: null,
    lines: const [],
  ).totalSum;

  Future<String?> _currency(String projectId) async =>
      (await _field.currentConfig(projectId))?.config.currency;

  /// Catalog items of [ids] on [warehouseId]; a SKU no longer in the catalog (gone or inactive) is
  /// left out (spec R-DATA-5). Without [ids] — every SKU with a stock record on the warehouse
  /// (spec §9.3).
  Future<Map<String, CatalogItem>> _items(
    Set<String>? ids, {
    String? warehouseId,
  }) async {
    final stock = <String, int>{};
    if (warehouseId != null) {
      final query = _db.select(_db.stock)
        ..where((s) => s.warehouseId.equals(warehouseId));
      if (ids != null) query.where((s) => s.productId.isIn(ids));
      for (final s in await query.get()) {
        stock[s.productId] = s.quantity;
      }
    }
    final wanted = ids ?? stock.keys.toSet();
    if (wanted.isEmpty) return const {};
    final products = await (_db.select(
      _db.products,
    )..where((p) => p.id.isIn(wanted) & p.active.equals(true))).get();
    final known = {
      for (final l in await _db.select(_db.priceLists).get()) l.id,
    };
    final prices = <String, Map<String, String>>{};
    for (final p in await (_db.select(
      _db.prices,
    )..where((p) => p.productId.isIn(wanted))).get()) {
      if (known.contains(p.priceListId)) {
        (prices[p.productId] ??= {})[p.priceListId] = p.price;
      }
    }
    final groups = <String, List<String>>{};
    for (final g in await _db.select(_db.productGroups).get()) {
      for (final id in _decodeList(g.productIds)) {
        if (id is String && wanted.contains(id)) {
          (groups[id] ??= []).add(g.id);
        }
      }
    }
    return {
      for (final p in products)
        p.id: CatalogItem(
          product: p,
          stock: stock[p.id] ?? 0,
          groups: groups[p.id] ?? const [],
          prices: prices[p.id] ?? const {},
        ),
    };
  }

  /// The catalog of [warehouseId] (spec §9.3): SKU with a stock record there, by name, case
  /// ignored.
  Future<List<CatalogItem>> catalogItems(String warehouseId) async {
    final items = (await _items(
      null,
      warehouseId: warehouseId,
    )).values.toList();
    int byName(CatalogItem a, CatalogItem b) {
      final c = a.product.name.toLowerCase().compareTo(
        b.product.name.toLowerCase(),
      );
      return c != 0 ? c : a.id.compareTo(b.id);
    }

    return items..sort(byName);
  }

  /// Groups of products (spec §9.4).
  Future<List<ProductGroupRow>> productGroups() =>
      _db.select(_db.productGroups).get();

  /// Everything the draft screen and the catalog read, again after every change of it.
  Stream<void> watchDraftSources() => _watch([
    _db.syncState,
    _db.configVersions,
    _db.products,
    _db.productGroups,
    _db.priceLists,
    _db.prices,
    _db.warehouses,
    _db.stock,
    _db.outletOrderData,
    _db.orderDrafts,
    _db.orderDraftLines,
  ], () async {});

  /// The draft of [outletId] with its lines and totals by the current catalog (spec §10, §11);
  /// null — there is none.
  Future<DraftView?> draftView(
    String userId,
    String projectId,
    String outletId,
  ) async {
    final draft = await this.draft(userId, outletId);
    if (draft == null) return null;
    final settings = await this.settings();
    final currency = await _currency(projectId);
    final rows = await lines(userId, outletId);
    final items = await _items({
      for (final l in rows) l.productId,
    }, warehouseId: draft.warehouseId);
    final paired = [for (final l in rows) (l, items[l.productId])];
    final totals = draftTotals(paired, draft, settings, currency ?? '');
    return DraftView(
      draft: draft,
      lines: [
        for (final (i, (line, item)) in paired.indexed)
          DraftLine(line, item, totals?.lines[i]),
      ],
      totals: totals,
      currency: currency,
    );
  }

  /// Stores [changes] of the lines at once (spec §9.6 «При сохранении»): quantity 0 removes a line,
  /// more creates or replaces it; a new line goes last. The prices of the lines become those the
  /// worker has seen (ADR-0138 p. 6).
  Future<void> saveLines(
    String userId,
    String outletId,
    List<LineChange> changes,
  ) => _db.transaction(() async {
    final existing = {
      for (final l in await lines(userId, outletId)) l.productId: l,
    };
    var next =
        existing.values.fold(-1, (m, l) => l.position > m ? l.position : m) + 1;
    for (final c in changes) {
      final line = existing[c.productId];
      if (c.quantity <= 0) {
        if (line != null) await _deleteLine(userId, outletId, c.productId);
        continue;
      }
      await _db
          .into(_db.orderDraftLines)
          .insertOnConflictUpdate(
            OrderDraftLinesCompanion.insert(
              userId: userId,
              outletId: outletId,
              productId: c.productId,
              quantity: c.quantity,
              priceListId: c.priceListId,
              discount: Value(c.discount),
              position: line?.position ?? next++,
            ),
          );
    }
    await _seen(userId, outletId);
  });

  /// Removes the line of [productId] (spec §10); [restoreLine] puts it back.
  Future<void> removeLine(String userId, String outletId, String productId) =>
      _db.transaction(() async {
        await _deleteLine(userId, outletId, productId);
        await _seen(userId, outletId);
      });

  /// Puts a removed [line] back where it was («Undo»).
  Future<void> restoreLine(OrderDraftLineRow line) => _db.transaction(() async {
    await _db.into(_db.orderDraftLines).insertOnConflictUpdate(line);
    await _seen(line.userId, line.outletId);
  });

  Future<void> _deleteLine(String userId, String outletId, String productId) =>
      (_db.delete(_db.orderDraftLines)..where(
            (l) =>
                l.userId.equals(userId) &
                l.outletId.equals(outletId) &
                l.productId.equals(productId),
          ))
          .go();

  /// Stores the prices of the lines as seen now.
  Future<void> _seen(String userId, String outletId) async {
    final rows = await lines(userId, outletId);
    final items = await _items({for (final l in rows) l.productId});
    await _update(
      userId,
      outletId,
      OrderDraftsCompanion(pricesSeen: Value(linePrices(rows, items))),
    );
  }

  /// The catalog changed the prices of the lines of the draft since the worker last saw them (spec
  /// R-DATA-3): true once, and the new prices count as seen. A draft without lines, or one whose
  /// lines were never saved with a price check, only takes the current prices.
  Future<bool> takePriceChange(String userId, String outletId) =>
      _db.transaction(() async {
        final draft = await this.draft(userId, outletId);
        if (draft == null) return false;
        final rows = await lines(userId, outletId);
        final items = await _items({for (final l in rows) l.productId});
        final now = linePrices(rows, items);
        final seen = draft.pricesSeen;
        if (seen == now) return false;
        await (_db.update(_db.orderDrafts)..where(
              (d) => d.userId.equals(userId) & d.outletId.equals(outletId),
            ))
            .write(OrderDraftsCompanion(pricesSeen: Value(now)));
        return seen != null && rows.isNotEmpty;
      });

  /// The order button of [outletId] for [userId]: null — none, the user may not order or the
  /// outlet has no active contract and no draft (spec §3.1, §6.4; scenario O-1).
  Stream<OrderEntry?> watchEntry(
    String userId,
    String projectId,
    String outletId,
  ) => _watch(
    [
      _db.syncState,
      _db.outletOrderData,
      _db.orderDrafts,
      _db.orderDraftLines,
      _db.priceLists,
      _db.prices,
      _db.products,
    ],
    () async {
      final settings = await this.settings();
      if (!settings.enabled) return null;
      final draft = await this.draft(userId, outletId);
      if (draft == null) {
        final data = await outletData(outletId);
        return data.activeContracts.isEmpty ? null : const OrderEntry();
      }
      final currency = await _currency(projectId);
      final (count, total) = await _sum(
        await lines(userId, outletId),
        draft,
        settings,
        currency,
      );
      return OrderEntry(
        draft: draft,
        lines: count,
        total: total,
        currency: currency,
      );
    },
  ).distinct();

  /// Drafts of [userId] for the «Orders» tab, the latest changed first.
  Stream<List<DraftSummary>> watchDrafts(String userId, String projectId) =>
      _watch(
        [
          _db.syncState,
          _db.orderDrafts,
          _db.orderDraftLines,
          _db.outlets,
          _db.priceLists,
          _db.prices,
          _db.products,
        ],
        () async {
          final settings = await this.settings();
          final currency = await _currency(projectId);
          final drafts =
              await (_db.select(_db.orderDrafts)
                    ..where((d) => d.userId.equals(userId))
                    ..orderBy([(d) => OrderingTerm.desc(d.updatedAt)]))
                  .get();
          return [
            for (final d in drafts)
              await () async {
                final outlet = await _field.outlet(d.outletId);
                final (count, total) = await _sum(
                  await lines(userId, d.outletId),
                  d,
                  settings,
                  currency,
                );
                return DraftSummary(d, outlet, count, total, currency);
              }(),
          ];
        },
      );

  final _queued = StreamController<void>.broadcast();

  /// Fires after «Send» put an order in the outbox: the app sends it at once, as a finished visit
  /// (ADR-0139 p. 2).
  Stream<void> get queuedEvents => _queued.stream;

  /// «Send» (RFC-7 «Состояния»): in one transaction freezes [body] — the `PUT /orders/{uuid}` body
  /// made from what the worker saw — and queues the order in the outbox. False, and nothing
  /// changes, when the draft is already queued or no longer is what the worker saw ([seen] and
  /// [seenLines], an edit of another screen meanwhile). A «Rejected» draft is sent as a new order:
  /// its UUID is [newId] (spec §12.1). A draft taken back from the queue and sent unchanged goes
  /// with its earlier frozen body, `created_on_device_at` too: the server may have that order
  /// already, and the same body is a repeat (200), not a second order (ADR-0139 p. 3).
  Future<bool> queue({
    required OrderDraftRow seen,
    required List<OrderDraftLineRow> seenLines,
    required Map<String, Object?> body,
    required String Function() newId,
  }) async {
    final queued = await _db.transaction(() async {
      final draft = await this.draft(seen.userId, seen.outletId);
      if (draft == null ||
          draft.status == OrderDraftStatus.queued ||
          // `prices_seen` is bookkeeping of the price check, not what the order says.
          draft.copyWith(pricesSeen: Value(seen.pricesSeen)) != seen ||
          !_sameLines(await lines(seen.userId, seen.outletId), seenLines)) {
        return false;
      }
      final again = draft.status == OrderDraftStatus.rejected;
      final id = again ? newId() : draft.id;
      final frozen = switch (draft.body) {
        final earlier? when !again && _sameOrder(earlier, body) => earlier,
        _ => jsonEncode(body),
      };
      await _update(
        draft.userId,
        draft.outletId,
        OrderDraftsCompanion(
          id: Value(id),
          status: const Value(OrderDraftStatus.queued),
          body: Value(frozen),
          rejection: const Value(null),
          sendAttempted: again ? const Value(false) : const Value.absent(),
        ),
      );
      await _db
          .into(_db.outbox)
          .insert(
            OutboxCompanion.insert(
              kind: OutboxKind.order,
              entityId: id,
              createdAt: _clock().toUtc(),
            ),
            mode: InsertMode.insertOrReplace,
          );
      return true;
    });
    if (queued) _queued.add(null);
    return queued;
  }

  /// [earlier] (a frozen body) says the same order as [body] but for the moment of «Send».
  static bool _sameOrder(String earlier, Map<String, Object?> body) {
    final Object? old;
    try {
      old = jsonDecode(earlier);
    } on FormatException {
      return false;
    }
    if (old is! Map<String, Object?>) return false;
    String without(Map<String, Object?> m) =>
        jsonEncode({...m}..remove('created_on_device_at'));
    return without(old) == without(body);
  }

  /// The same lines in any order: the screen shows them grouped by stock.
  static bool _sameLines(List<OrderDraftLineRow> a, List<OrderDraftLineRow> b) {
    final byId = {for (final l in b) l.productId: l};
    return a.length == b.length &&
        byId.length == b.length &&
        a.every((l) => byId[l.productId] == l);
  }

  /// The UUID of the order whose send is in flight, if any (ADR-0139 p. 3).
  Future<String?> sendingOrder() async =>
      (await (_db.select(_db.syncState)
                ..where((s) => s.key.equals(SyncState.orderSending)))
              .getSingleOrNull())
          ?.value;

  /// «Back to draft» (RFC-7 «Состояния»): takes the queued order of [outletId] out of the outbox,
  /// the draft is editable again. False while its send is in flight: the button waits for the
  /// outcome. The UUID and the frozen body stay: sent again unchanged, it is the same order. After
  /// an attempt of unclear outcome (`send_attempted`, set by the sync) the server may have it
  /// (ADR-0139 p. 3).
  Future<bool> unqueue(String userId, String outletId) =>
      _db.transaction(() async {
        final draft = await this.draft(userId, outletId);
        if (draft == null || draft.status != OrderDraftStatus.queued) {
          return false;
        }
        if (await sendingOrder() == draft.id) return false;
        await (_db.delete(_db.outbox)..where(
              (o) =>
                  o.kind.equalsValue(OutboxKind.order) &
                  o.entityId.equals(draft.id),
            ))
            .go();
        await _update(
          userId,
          outletId,
          OrderDraftsCompanion(status: const Value(OrderDraftStatus.draft)),
        );
        return true;
      });

  /// Deletes the draft of [outletId] with its lines (spec §6.4); a queued order is not deleted
  /// (RFC-4: it is already sent for the worker). True if it went.
  Future<bool> deleteDraft(String userId, String outletId) =>
      _db.transaction(() async {
        final draft = await this.draft(userId, outletId);
        if (draft == null || draft.status == OrderDraftStatus.queued) {
          return false;
        }
        await _deleteDrafts(userId, [outletId]);
        return true;
      });

  /// «Delete all drafts» (RFC-7): drafts and rejected ones of [userId]; queued orders stay. The
  /// catalog is not touched (spec §20 No. 30). The number deleted.
  Future<int> deleteAllDrafts(String userId) => _db.transaction(() async {
    final outlets =
        await (_db.selectOnly(_db.orderDrafts)
              ..addColumns([_db.orderDrafts.outletId])
              ..where(
                _db.orderDrafts.userId.equals(userId) &
                    _db.orderDrafts.status
                        .equalsValue(OrderDraftStatus.queued)
                        .not(),
              ))
            .map((r) => r.read(_db.orderDrafts.outletId)!)
            .get();
    await _deleteDrafts(userId, outlets);
    return outlets.length;
  });

  Future<void> _deleteDrafts(String userId, List<String> outletIds) async {
    if (outletIds.isEmpty) return;
    await (_db.delete(
      _db.orderDraftLines,
    )..where((l) => l.userId.equals(userId) & l.outletId.isIn(outletIds))).go();
    await (_db.delete(
      _db.orderDrafts,
    )..where((d) => d.userId.equals(userId) & d.outletId.isIn(outletIds))).go();
  }

  /// The name of the signed-in user [userId] («Responsible» of the order PDF, spec §14).
  Future<String?> userName(String userId) async => (await (_db.select(
    _db.users,
  )..where((u) => u.id.equals(userId))).getSingleOrNull())?.name;

  /// Visit [id] on the phone: whether a draft opened from it still sends `visit_id` (ADR-0137
  /// p. 4).
  Future<VisitRow?> visit(String id) =>
      (_db.select(_db.visits)..where((v) => v.id.equals(id))).getSingleOrNull();

  /// The number of the accepted order [id], if the phone has it.
  Future<int?> acceptedNumber(String id) async => (await (_db.select(
    _db.orders,
  )..where((o) => o.id.equals(id.toLowerCase()))).getSingleOrNull())?.number;

  static SyncOrder? _order(OrderRow row) {
    try {
      return SyncOrder.fromJson(jsonDecode(row.record) as Map<String, Object?>);
    } on Object {
      return null;
    }
  }

  /// «Sent» (spec §13.2): the accepted orders on the phone, the latest accepted first; they open
  /// without the network (RFC-4). A record that does not parse is left out (spec R-DATA-6).
  Stream<List<SentOrder>> watchSent() =>
      _watch([_db.orders, _db.outlets], () async {
        final rows =
            await (_db.select(_db.orders)..orderBy([
                  (o) => OrderingTerm.desc(o.acceptedAt),
                  (o) => OrderingTerm.desc(o.number),
                ]))
                .get();
        return [
          for (final row in rows)
            if (_order(row) case final order?)
              SentOrder(order, await _field.outlet(row.outletId)),
        ];
      });

  /// The accepted order [id] (spec §13.3); null — not on the phone.
  Future<SentOrder?> sentOrder(String id) async {
    final row = await (_db.select(
      _db.orders,
    )..where((o) => o.id.equals(id))).getSingleOrNull();
    if (row == null) return null;
    final order = _order(row);
    if (order == null) return null;
    return SentOrder(order, await _field.outlet(row.outletId));
  }

  /// Names of what an order refers to, from the catalog and outlet data on the phone: SKU,
  /// price lists, warehouses; ids in lower case.
  Future<Map<String, String>> names({
    Iterable<String> products = const [],
  }) async {
    final ids = {for (final p in products) p.toLowerCase()};
    return {
      for (final p in await (_db.select(
        _db.products,
      )..where((p) => p.id.isIn(ids))).get())
        p.id: p.name,
      for (final l in await _db.select(_db.priceLists).get()) l.id: l.name,
      for (final w in await _db.select(_db.warehouses).get()) w.id: w.name,
    };
  }

  /// The accepted order made in [visitId], if the stream brought one (RFC-4 «Вход»: «№ N · sum»).
  Stream<AcceptedOrder?> watchVisitOrder(String visitId) =>
      (_db.select(_db.orders)
            ..where((o) => o.visitId.equals(visitId))
            ..orderBy([(o) => OrderingTerm.desc(o.acceptedAt)])
            ..limit(1))
          .watchSingleOrNull()
          .map((row) {
            if (row == null) return null;
            try {
              final order = SyncOrder.fromJson(
                jsonDecode(row.record) as Map<String, Object?>,
              );
              return AcceptedOrder(
                order.number,
                order.totalSum,
                order.currency,
              );
            } on Object {
              return null;
            }
          });
}
