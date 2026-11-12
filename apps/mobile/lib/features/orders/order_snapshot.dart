import 'package:sfa_config/sfa_config.dart'
    show DeliveryDateIssue, PriceRule, checkDeliveryDate;

import '../../api/generated/models/sync_contract.dart';
import '../../data/db/database.dart';
import '../../data/orders.dart';
import '../../ui/widgets/date_fields.dart' show isoDay;
import '../visit/visit_context.dart' show localDate;
import 'quantity_form.dart';

/// «Today» of orders: the date in the zone of the project, the phone's own without one (ADR-0127
/// p. 6).
String orderToday(OrderSettings settings, DateTime now) =>
    settings.timezone.isEmpty
    ? isoDay(now.toLocal())
    : localDate(now, settings.timezone);

/// What the draft screen and the catalog read of one draft at a time (spec §9, §10): the settings,
/// the outlet, the draft with its lines by the current catalog, price lists and warehouses, the
/// outlet data.
class OrderSnapshot {
  const OrderSnapshot({
    this.settings = OrderSettings.off,
    this.outlet,
    this.view,
    this.catalog = const OrderCatalog(),
    this.data = const OutletOrderInfo(),
    this.catalogReady = false,
    this.today = '',
    this.sending = false,
  });

  static Future<OrderSnapshot> load(
    OrderData orders,
    Future<OutletRow?> Function(String id) outlet, {
    required String userId,
    required String projectId,
    required String outletId,
    required DateTime now,
  }) async {
    final settings = await orders.settings();
    final view = await orders.draftView(userId, projectId, outletId);
    final sending = await orders.sendingOrder();
    return OrderSnapshot(
      settings: settings,
      outlet: await outlet(outletId),
      view: view,
      catalog: await orders.catalog(),
      data: await orders.outletData(outletId),
      catalogReady: await orders.catalogReady(),
      today: orderToday(settings, now),
      sending: sending != null && sending == view?.draft.id,
    );
  }

  final OrderSettings settings;
  final OutletRow? outlet;

  /// Null — the draft is not there (yet).
  final DraftView? view;
  final OrderCatalog catalog;
  final OutletOrderInfo data;

  /// The first sync of the catalog streams is over (spec R-DATA-2).
  final bool catalogReady;

  /// `YYYY-MM-DD` of the project.
  final String today;

  /// The `PUT` of this queued order is in flight: «Back to draft» waits (RFC-7 «Состояния»).
  final bool sending;

  OrderDraftStatus get status => draft?.status ?? OrderDraftStatus.draft;

  /// «Queued»: read only (RFC-4 «В очереди»).
  bool get queued => status == OrderDraftStatus.queued;

  /// The refusal of a «Rejected» draft.
  OrderRefusal? get refusal => draft == null ? null : OrderRefusal.of(draft!);

  OrderDraftRow? get draft => view?.draft;

  /// The chosen contract among the active ones.
  SyncContract? get contract =>
      data.activeContracts.where((c) => c.id == draft?.contractId).firstOrNull;

  List<PriceRule> get rules => priceRules(contract);

  PriceListRow? priceList(String? id) =>
      catalog.priceLists.where((p) => p.id == id).firstOrNull;

  WarehouseRow? get warehouse =>
      catalog.warehouses.where((w) => w.id == draft?.warehouseId).firstOrNull;

  /// The details are complete (spec §6.3).
  bool get complete => draft != null && detailsComplete(draft!, settings);

  /// The stored delivery date has passed or became a closed day (spec §6.3).
  DeliveryDateIssue? get dateIssue {
    final date = draft?.deliveryDate;
    if (date == null || today.isEmpty) return null;
    return switch (checkDeliveryDate(date, today, data.closedDays)) {
      final issue? &&
          (DeliveryDateIssue.notFuture || DeliveryDateIssue.closed) =>
        issue,
      _ => null,
    };
  }

  /// The draft can be sent (spec §6.3): complete details, a line, none unavailable, a valid date.
  bool get sendable {
    final view = this.view;
    if (view == null || queued || !catalogReady || today.isEmpty) return false;
    return draftSendable(
      view.draft,
      settings,
      today: today,
      closedDays: data.closedDays,
      lines: view.lines.length,
      unavailableLines: view.unavailableLines,
    );
  }

  DraftLine? line(String productId) =>
      view?.lines.where((l) => l.productId == productId).firstOrNull;

  /// [item] as «Quantity» edits it: its line, and the price list spec §8 gives it.
  PickItem pick(CatalogItem item) {
    final line = this.line(item.id)?.line;
    return PickItem(
      item: item,
      line: line,
      resolved: draft == null ? null : priceListOf(item, line, draft!, rules),
    );
  }

  QuantityForm form(List<PickItem> items) => QuantityForm(
    items: items,
    draft: draft!,
    settings: settings,
    priceLists: catalog.priceLists,
    currency: view?.currency ?? '',
  );
}
