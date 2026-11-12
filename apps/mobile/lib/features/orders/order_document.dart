import 'package:flutter/widgets.dart';
import 'package:intl/intl.dart' show DateFormat;
import 'package:sfa_config/sfa_config.dart' show currencyDigits;

import '../../api/generated/models/sync_order_delivery_method.dart';
import '../../data/db/database.dart' show DeliveryMethod, OutletRow;
import '../../data/orders.dart';
import '../../l10n/language.dart';
import '../../ui/widgets/number_field.dart' show decimalSeparator;
import 'order_snapshot.dart';

/// A column of the order document: its label and whether its values are numbers (right-aligned).
class OrderDocumentColumn {
  const OrderDocumentColumn(this.label, {this.numeric = true});

  final String label;
  final bool numeric;
}

/// What the order PDF shows (spec §14), every label and value already localized and formatted in
/// the language of the interface: the renderer (`order_pdf.dart`) only lays it out.
class OrderDocument {
  const OrderDocument({
    required this.title,
    required this.generated,
    required this.head,
    required this.columns,
    required this.rows,
    required this.totals,
    required this.note,
    required this.fileName,
  });

  /// «Order (draft)», «Order No. 1042».
  final String title;

  /// «Generated 11.11.2026 11:05».
  final String generated;

  /// The header fields, «name: value» (spec §14 «Поля заголовка»).
  final List<(String, String)> head;
  final List<OrderDocumentColumn> columns;

  /// One per line, as many cells as [columns].
  final List<List<String>> rows;

  /// The totals row, as many cells as [columns]: «Total», Σ quantity, Σ VAT, Σ sum, Σ weight.
  final List<String> totals;

  /// Under the table: what the amounts are and the currency.
  final String note;

  /// The file the share sheet gets (`Order_Biedronka_13-11.pdf`).
  final String fileName;

  /// The text of the document cell by cell, for tests and the screen reader.
  Iterable<String> get texts sync* {
    yield title;
    yield generated;
    for (final (k, v) in head) {
      yield k;
      yield v;
    }
    for (final c in columns) {
      yield c.label;
    }
    for (final r in rows) {
      yield* r;
    }
    yield* totals;
    yield note;
  }
}

/// Formatting of the document in the language of [context]: money with the digits of the
/// currency, the decimal separator of the language, full dates.
class _Format {
  _Format(BuildContext context, this.currency)
    : l10n = context.l10n,
      separator = decimalSeparator(context),
      locale = Localizations.localeOf(context);

  final AppLocalizations l10n;
  final String separator;
  final Locale locale;
  final String currency;

  bool get _ru => locale.languageCode == 'ru';

  String decimal(String value) => value.replaceAll('.', separator);

  /// Money without the currency (it is in the note): `113,76`.
  String money(String amount) =>
      decimal(decimalDigits(amount, currencyDigits(currency)));

  String weight(String kg) => decimal(trimDecimal(kg));

  String percent(String value) =>
      l10n.orderPercent(decimal(trimDecimal(value)));

  String date(DateTime day) => DateFormat(
    _ru ? 'dd.MM.yyyy' : 'd MMM yyyy',
    locale.toLanguageTag(),
  ).format(day);

  String day(String iso) => switch (DateTime.tryParse(iso)) {
    final d? => date(d),
    null => iso,
  };

  String time(DateTime at) => DateFormat('HH:mm').format(at);

  String generated(DateTime now) =>
      l10n.orderPdfGenerated(date(now.toLocal()), time(now.toLocal()));

  String yesNo(bool value) => value ? l10n.yes : l10n.no;
}

/// A discount above zero (`5`, `7.5`); `0` and none are not shown (spec §14 «Скидка на заказ»).
bool _positive(String? discount) =>
    discount != null && (double.tryParse(discount) ?? 0) > 0;

const _empty = '—';

/// Outlet code, outlet name and address — always, «—» without the outlet (spec §14).
List<(String, String)> _outlet(AppLocalizations l10n, OutletRow? outlet) {
  String or(String? v) => v == null || v.trim().isEmpty ? _empty : v;
  return [
    (l10n.orderPdfOutletCode, or(outlet?.externalCode)),
    (l10n.orderOutlet, or(outlet?.name)),
    (l10n.orderPdfAddress, or(outlet?.address)),
  ];
}

/// A file name the share sheet and the receiving app accept: no path separators or spaces.
String _fileName(List<String> parts) =>
    '${parts.where((p) => p.isNotEmpty).map((p) => p.trim().replaceAll(RegExp(r'[\\/:*?"<>|\s]+'), '_')).join('_')}.pdf';

/// The columns of spec §14: line number, product, quantity, unit price — [price] names which one
/// —, the line discount only with `discount_edit`, VAT, sum, weight.
List<OrderDocumentColumn> _columns(
  AppLocalizations l10n, {
  required String price,
  required bool discounts,
  required String vat,
}) => [
  OrderDocumentColumn(l10n.orderPdfLineNo),
  OrderDocumentColumn(l10n.orderPdfProduct, numeric: false),
  OrderDocumentColumn(l10n.orderPdfQuantity),
  OrderDocumentColumn(price),
  if (discounts) OrderDocumentColumn(l10n.orderPdfLineDiscount),
  OrderDocumentColumn(vat),
  OrderDocumentColumn(l10n.orderPdfSum),
  OrderDocumentColumn(l10n.orderPdfWeight),
];

/// The PDF of a ready draft (spec §14 «PDF черновика»): its current lines with the price list
/// price («List price») and the sum after discounts (§11.2); a line the catalog no longer prices
/// is listed without price, VAT and sum and is not in the totals (spec R-DATA-7).
OrderDocument draftDocument(
  BuildContext context,
  OrderSnapshot snapshot, {
  required String responsible,
  required DateTime now,
}) {
  final view = snapshot.view!;
  final draft = view.draft;
  final settings = snapshot.settings;
  final currency = view.currency ?? '';
  final f = _Format(context, currency);
  final l10n = f.l10n;
  final outlet = snapshot.outlet;
  final contract = snapshot.contract;
  final method = DeliveryMethod.of(draft.deliveryMethod);
  final promo = snapshot.data.promos
      .where((p) => p.id == draft.promoId)
      .firstOrNull;
  final rates = {
    for (final l in view.lines)
      if (!l.unavailable) l.item?.product.vatRate ?? settings.vatRate,
  };
  final rate = rates.length == 1 ? rates.single : null;
  final totals = view.totals;
  return OrderDocument(
    title: l10n.orderPdfDraftTitle,
    generated: f.generated(now),
    head: [
      ..._outlet(l10n, outlet),
      (l10n.orderContract, contract?.name ?? _empty),
      (l10n.orderCounterparty, contract?.counterpartyName ?? _empty),
      (l10n.orderResponsible, responsible.isEmpty ? _empty : responsible),
      (l10n.orderDeliveryDate, f.day(draft.deliveryDate ?? _empty)),
      if (settings.deliveryTypeEnabled && method != null)
        (
          l10n.orderDeliveryMethod,
          method == DeliveryMethod.pickup
              ? l10n.orderPickup
              : l10n.orderShipment,
        ),
      (l10n.orderWarehouse, snapshot.warehouse?.name ?? _empty),
      (
        l10n.orderPriceList,
        snapshot.priceList(draft.priceListId)?.name ?? _empty,
      ),
      // Only while the project has promotions on (ADR-0141 p. 9 c), as «Details» show it.
      if (settings.promoEnabled)
        (
          l10n.orderPromo,
          promo?.name ??
              f.yesNo(draft.promoId != null || draft.promoParticipation),
        ),
      if (settings.discountEdit && _positive(draft.discount))
        (l10n.orderPdfOrderDiscount, f.percent(draft.discount!)),
    ],
    columns: _columns(
      l10n,
      price: l10n.orderPdfListPrice,
      discounts: settings.discountEdit,
      vat: rate == null
          ? l10n.orderTotalsVat
          : l10n.orderTotalsVatRate(f.decimal(trimDecimal(rate))),
    ),
    rows: [
      for (final (i, l) in view.lines.indexed)
        [
          '${i + 1}',
          l.item?.product.name ?? l10n.orderProductGone,
          '${l.line.quantity}',
          if (l.unavailable) '' else f.money(l.price!),
          if (settings.discountEdit)
            _positive(l.line.discount) ? f.percent(l.line.discount!) : '',
          if (l.unavailable) '' else f.money(l.totals!.vat),
          if (l.unavailable) l10n.orderUnavailable else f.money(l.totals!.sum),
          if (l.unavailable) '' else f.weight(l.totals!.weightKg),
        ],
    ],
    totals: [
      '',
      l10n.orderTotalsSum,
      '${totals?.totalQuantity ?? 0}',
      '',
      if (settings.discountEdit) '',
      totals == null ? _empty : f.money(totals.totalVat),
      totals == null ? _empty : f.money(totals.totalSum),
      totals == null ? _empty : f.weight(totals.totalWeightKg),
    ],
    note: l10n.orderPdfDraftNote(currency),
    fileName: _fileName([
      l10n.orderPdfFile,
      outlet?.name ?? '',
      if (draft.deliveryDate case final d?)
        if (DateTime.tryParse(d) case final day?)
          DateFormat('dd-MM').format(day),
    ]),
  );
}

/// The PDF of a sent order (spec §14 «PDF отправленного заказа»): the number and the creation on
/// the phone, the final lines of the accounting system when there are any, otherwise those of the
/// pre-order (`SentLine.of`, spec §20 No. 22). Prices come from the server with the discount in
/// them («Discounted price»): sums are those of the server, discounts are shown for reference only
/// and not applied again (No. 23).
OrderDocument sentDocument(
  BuildContext context,
  SentOrder sent, {
  required Map<String, String> names,
  required OutletOrderInfo data,
  required OrderSettings settings,
  required String responsible,
  required DateTime now,
}) {
  final order = sent.order;
  final f = _Format(context, order.currency);
  final l10n = f.l10n;
  String id(String value) => value.toLowerCase();
  final contract = data.contracts
      .where((c) => c.id == id(order.contractId))
      .firstOrNull;
  final promo = switch (order.promoId) {
    final p? => data.promos.where((x) => x.id == id(p)).firstOrNull,
    null => null,
  };
  final created = order.createdOnDeviceAt.toLocal();
  final lines = SentLine.of(order);
  final totals = sentTotals(lines);
  final discounts = settings.discountEdit;
  return OrderDocument(
    title: l10n.orderTitle(order.number),
    generated: f.generated(now),
    head: [
      (l10n.orderPdfCreated, '${f.date(created)} ${f.time(created)}'),
      ..._outlet(l10n, sent.outlet),
      (l10n.orderContract, contract?.name ?? _empty),
      (l10n.orderCounterparty, contract?.counterpartyName ?? _empty),
      (l10n.orderResponsible, responsible.isEmpty ? _empty : responsible),
      (l10n.orderDeliveryDate, f.day(order.deliveryDate)),
      if (settings.deliveryTypeEnabled)
        if (switch (order.deliveryMethod) {
              SyncOrderDeliveryMethod.shipment => l10n.orderShipment,
              SyncOrderDeliveryMethod.pickup => l10n.orderPickup,
              _ => null,
            }
            case final method?)
          (l10n.orderDeliveryMethod, method),
      (l10n.orderWarehouse, names[id(order.warehouseId)] ?? _empty),
      (l10n.orderPriceList, names[id(order.priceListId)] ?? _empty),
      if (settings.promoEnabled)
        (
          l10n.orderPromo,
          promo?.name ??
              f.yesNo(order.promoId != null || order.promoParticipation),
        ),
      if (discounts && _positive(order.discountPercent))
        (l10n.orderPdfOrderDiscount, f.percent(order.discountPercent!)),
    ],
    columns: _columns(
      l10n,
      price: l10n.orderPdfDiscountedPrice,
      discounts: discounts,
      vat: l10n.orderTotalsVat,
    ),
    rows: [
      for (final (i, l) in lines.indexed)
        [
          '${i + 1}',
          names[l.productId] ?? l10n.orderProductGone,
          '${l.quantity}',
          f.money(l.unitPrice),
          if (discounts) _positive(l.discount) ? f.percent(l.discount!) : '',
          f.money(l.vat),
          f.money(l.sum),
          f.weight(l.weightKg),
        ],
    ],
    totals: [
      '',
      l10n.orderTotalsSum,
      '${totals.quantity}',
      '',
      if (discounts) '',
      f.money(totals.vat),
      f.money(totals.sum),
      f.weight(totals.weightKg),
    ],
    note: l10n.orderPdfSentNote(order.currency),
    fileName: _fileName([l10n.orderPdfFile, '${order.number}']),
  );
}
