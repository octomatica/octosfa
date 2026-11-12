import 'dart:async';

import 'package:flutter/material.dart';
import 'package:sfa_config/sfa_config.dart' show currencyDigits;

import '../../api/generated/models/sync_order_delivery_method.dart';
import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/orders.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import '../../ui/widgets/status_message.dart';
import '../../ui/widgets/test_id.dart';
import '../../ui/widgets/number_field.dart' show decimalSeparator;
import 'order_format.dart';
import 'order_document.dart';
import 'order_messages.dart';
import 'order_pdf_screen.dart';

/// What the screen of a sent order reads (spec §13.3): the order, names from the catalog and the
/// outlet data on the phone.
class SentOrderView {
  const SentOrderView({
    required this.sent,
    required this.names,
    required this.data,
    this.settings = OrderSettings.off,
  });

  final SentOrder sent;

  /// SKU, price lists and warehouses by id.
  final Map<String, String> names;
  final OutletOrderInfo data;

  /// What the PDF shows of the discounts and the delivery method (spec §14).
  final OrderSettings settings;
}

/// A sent order, read only (RFC-4 «Отправленный заказ», spec §13.3): number, creation on the
/// phone, the details as «name: value», lines «quantity × price with discount» — the final lines
/// of the accounting system when there are any —, VAT and totals with pieces and weight. Read from
/// the phone: opens without the network. «Order PDF» at the bottom (spec §14); a read that fails
/// says «Failed to load order details» instead of a spinner (spec §20 No. 24).
class SentOrderScreen extends StatefulWidget {
  const SentOrderScreen({
    super.key,
    required this.session,
    required this.work,
    required this.orderId,
  });

  final Session session;
  final FieldWork work;
  final String orderId;

  @override
  State<SentOrderScreen> createState() => _SentOrderScreenState();
}

class _SentOrderScreenState extends State<SentOrderScreen> {
  late final Future<SentOrderView?> _view = _load();

  Future<SentOrderView?> _load() async {
    final orders = widget.work.orders!;
    final sent = await orders.sentOrder(widget.orderId);
    if (sent == null) return null;
    final order = sent.order;
    return SentOrderView(
      sent: sent,
      names: await orders.names(
        products: [for (final l in SentLine.of(order)) l.productId],
      ),
      data: await orders.outletData(order.outletId.toLowerCase()),
      settings: await orders.settings(),
    );
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<SentOrderView?>(
    future: _view,
    builder: (context, snapshot) {
      final l10n = context.l10n;
      final view = snapshot.data;
      final done = snapshot.connectionState == ConnectionState.done;
      return Scaffold(
        appBar: AppBar(
          leading: BackButton(
            onPressed: () => Navigator.of(context).maybePop(),
          ),
          title: Text(
            view == null
                ? l10n.ordersSent
                : l10n.orderTitle(view.sent.order.number),
            key: const Key('sent.title'),
          ),
        ),
        body: view != null
            ? _Body(view: view, responsible: widget.session.user.name)
            : snapshot.hasError
            ? Padding(
                padding: const EdgeInsets.all(SfaSpacing.l),
                child: StatusMessage(
                  key: const Key('sent.load_failed'),
                  status: SfaStatus.error,
                  text: l10n.orderDetailsLoadFailed,
                ),
              )
            : done
            ? Center(
                child: Text(l10n.ordersSentEmpty, key: const Key('sent.gone')),
              )
            : const Center(child: CircularProgressIndicator()),
        bottomNavigationBar: view == null
            ? null
            : BottomActionBar(
                child: TestId(
                  'sent.pdf',
                  child: FilledButton.tonalIcon(
                    key: const Key('sent.pdf'),
                    onPressed: () => _pdf(context, view),
                    icon: const Icon(Icons.description_outlined),
                    label: Text(l10n.orderPdfOpen),
                  ),
                ),
              ),
      );
    },
  );

  void _pdf(BuildContext context, SentOrderView view) => unawaited(
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => OrderPdfScreen(
          share: widget.work.fileShare,
          view: widget.work.pdfView,
          // The same source as the draft's (ADR-0141 p. 4).
          responsible: () =>
              widget.work.orders!.userName(widget.session.user.id),
          document: (context, responsible) => sentDocument(
            context,
            view.sent,
            names: view.names,
            data: view.data,
            settings: view.settings,
            responsible: responsible,
            now: widget.work.clock(),
          ),
        ),
      ),
    ),
  );
}

class _Body extends StatelessWidget {
  const _Body({required this.view, required this.responsible});

  final SentOrderView view;
  final String responsible;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final colors = SfaColors.of(context);
    final material = MaterialLocalizations.of(context);
    final order = view.sent.order;
    final outlet = view.sent.outlet;
    final currency = order.currency;
    String money(String amount) => formatServerMoney(context, amount, currency);
    String id(String value) => value.toLowerCase();
    final contract = view.data.contracts
        .where((c) => c.id == id(order.contractId))
        .firstOrNull;
    final promo = switch (order.promoId) {
      final p? => view.data.promos.where((x) => x.id == id(p)).firstOrNull,
      null => null,
    };
    final created = order.createdOnDeviceAt.toLocal();
    final delivery = [
      orderShortDate(context, order.deliveryDate),
      ?switch (order.deliveryMethod) {
        SyncOrderDeliveryMethod.shipment => l10n.orderShipment,
        SyncOrderDeliveryMethod.pickup => l10n.orderPickup,
        _ => null,
      },
    ].join(' · ');
    String percent(String value) => l10n.orderPercent(
      trimDecimal(value).replaceAll('.', decimalSeparator(context)),
    );
    final head = <(String, String)>[
      (l10n.orderOutlet, [?outlet?.name, ?outlet?.address].join(', ')),
      if (contract != null) (l10n.orderContract, contract.name),
      if (contract != null) (l10n.orderCounterparty, contract.counterpartyName),
      (l10n.orderResponsible, responsible),
      (l10n.orderDelivery, delivery),
      if (view.names[id(order.warehouseId)] case final name?)
        (l10n.orderWarehouse, name),
      if (view.names[id(order.priceListId)] case final name?)
        (l10n.orderPriceList, name),
      if (promo != null)
        (l10n.orderPromo, promo.name)
      else if (order.promoParticipation)
        (l10n.orderPromo, l10n.orderPromoParticipation),
      if (order.discountPercent case final d?)
        (l10n.orderDiscountShort, percent(d)),
      if (order.comment case final c?) (l10n.orderComment, c),
    ];
    final lines = SentLine.of(order);
    final totals = sentTotals(lines);
    return ListView(
      key: const Key('sent.order'),
      padding: const EdgeInsets.all(SfaSpacing.l),
      children: [
        Text(
          l10n.orderCreatedAt(
            material.formatShortDate(created),
            material.formatTimeOfDay(
              TimeOfDay.fromDateTime(created),
              alwaysUse24HourFormat: true,
            ),
          ),
          key: const Key('sent.created'),
          style: text.bodyMedium?.copyWith(color: colors.textSecondary),
        ),
        const SizedBox(height: SfaSpacing.m),
        Card(
          key: const Key('sent.details'),
          child: Padding(
            padding: const EdgeInsets.all(SfaSpacing.l),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final (name, value) in head)
                  Padding(
                    padding: const EdgeInsets.only(bottom: SfaSpacing.xs),
                    child: Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(
                            text: '$name: ',
                            style: TextStyle(color: colors.textSecondary),
                          ),
                          TextSpan(text: value),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            SfaSpacing.xs,
            SfaSpacing.m,
            SfaSpacing.xs,
            SfaSpacing.s,
          ),
          child: Text(
            l10n.orderSentLines(lines.length),
            style: text.labelLarge?.copyWith(color: colors.textSecondary),
          ),
        ),
        for (final l in lines)
          Card(
            key: Key('sent.line.${l.productId}'),
            margin: const EdgeInsets.only(bottom: SfaSpacing.s),
            child: Padding(
              padding: const EdgeInsets.all(SfaSpacing.m),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Text(
                          view.names[l.productId] ?? l10n.orderProductGone,
                          style: text.titleSmall,
                        ),
                      ),
                      Text(
                        money(l.sum),
                        key: Key('sent.line_sum.${l.productId}'),
                        style: text.titleSmall,
                      ),
                    ],
                  ),
                  const SizedBox(height: SfaSpacing.xs),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          [
                            l10n.orderSentLine(l.quantity, money(l.unitPrice)),
                            if (l.discount case final d?)
                              formatOrderDiscount(context, trimDecimal(d)),
                          ].join(' · '),
                          key: Key('sent.line_calc.${l.productId}'),
                          style: text.bodySmall?.copyWith(
                            color: colors.textSecondary,
                          ),
                        ),
                      ),
                      Text(
                        l10n.orderLineVat(
                          decimalDigits(
                            l.vat,
                            currencyDigits(currency),
                          ).replaceAll('.', decimalSeparator(context)),
                        ),
                        style: text.bodySmall?.copyWith(
                          color: colors.textSecondary,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        Card(
          key: const Key('sent.totals'),
          margin: const EdgeInsets.only(
            top: SfaSpacing.s,
            bottom: SfaSpacing.m,
          ),
          child: Padding(
            padding: const EdgeInsets.all(SfaSpacing.l),
            child: Column(
              children: [
                Row(
                  children: [
                    _cell(
                      context,
                      l10n.orderTotalsPieces,
                      '${totals.quantity}',
                      const Key('sent.totals.pieces'),
                    ),
                    _cell(
                      context,
                      l10n.orderTotalsWeight,
                      l10n.orderWeight(
                        trimDecimal(totals.weightKg)
                            .replaceAll('.', decimalSeparator(context)),
                      ),
                      const Key('sent.totals.weight'),
                    ),
                  ],
                ),
                const SizedBox(height: SfaSpacing.s),
                Row(
                  children: [
                    _cell(
                      context,
                      l10n.orderTotalsVat,
                      money(totals.vat),
                      const Key('sent.totals.vat'),
                    ),
                    _cell(
                      context,
                      l10n.orderTotalsSum,
                      money(totals.sum),
                      const Key('sent.totals.sum'),
                      big: true,
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
        Text(
          l10n.orderSentHint,
          style: text.bodySmall?.copyWith(color: colors.textSecondary),
        ),
      ],
    );
  }

  Widget _cell(
    BuildContext context,
    String label,
    String value,
    Key key, {
    bool big = false,
  }) {
    final text = Theme.of(context).textTheme;
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: text.bodySmall),
          Text(
            value,
            key: key,
            style: big ? text.titleLarge : text.titleMedium,
          ),
        ],
      ),
    );
  }
}
