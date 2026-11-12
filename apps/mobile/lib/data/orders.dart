import 'dart:async';
import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:sfa_config/sfa_config.dart'
    show TotalsLine, checkDeliveryDate, orderTotals;

import '../api/generated/models/sync_contract.dart';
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
}

/// An accepted order: its number and sum (stream `orders`).
class AcceptedOrder {
  const AcceptedOrder(this.number, this.totalSum, this.currency);

  final int number;
  final String totalSum;
  final String currency;
}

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
    final ids = {for (final l in lines) l.productId};
    final products = {
      for (final p in await (_db.select(
        _db.products,
      )..where((p) => p.id.isIn(ids))).get())
        p.id: p,
    };
    final prices = {
      for (final p in await (_db.select(
        _db.prices,
      )..where((p) => p.productId.isIn(ids))).get())
        (p.productId, p.priceListId): p.price,
    };
    final input = <TotalsLine>[];
    for (final l in lines) {
      final product = products[l.productId];
      input.add(
        TotalsLine(
          quantity: l.quantity,
          price: product == null ? null : prices[(l.productId, l.priceListId)],
          discount: settings.discountEdit ? l.discount : null,
          vatRate: product?.vatRate,
          weightKg: product?.weightKg ?? '0',
        ),
      );
    }
    try {
      final totals = orderTotals(
        currency: currency ?? '',
        vatRate: settings.vatRate ?? '0',
        orderDiscount: settings.discountEdit ? draft.discount : null,
        lines: input,
      );
      return (totals.lineCount, currency == null ? null : totals.totalSum);
    } on RangeError {
      return (0, null);
    }
  }

  String _zero(String currency) => orderTotals(
    currency: currency,
    vatRate: '0',
    orderDiscount: null,
    lines: const [],
  ).totalSum;

  Future<String?> _currency(String projectId) async =>
      (await _field.currentConfig(projectId))?.config.currency;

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
