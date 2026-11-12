import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:intl/intl.dart' show DateFormat;
import 'package:sfa_config/sfa_config.dart' show DeliveryDateIssue;

import '../../data/db/database.dart' show OrderDraftStatus;
import '../../data/orders.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import '../../ui/widgets/number_field.dart' show decimalSeparator;
import '../../ui/widgets/status_message.dart';
import '../../ui/widgets/test_id.dart';
import 'order_draft_bloc.dart';
import 'order_format.dart';
import 'order_quantity_sheet.dart';
import 'order_messages.dart';
import 'order_snapshot.dart';

/// The draft screen (RFC-4 «Заказы» «Черновик», spec §10): the outlet; the details in short, a tap
/// opens them; lines grouped by stock with price, discount, VAT, sum and «48 of 240 in stock»; a
/// tap on a line — «Quantity», a swipe removes it with «Undo»; totals; «+ Products» and «Send» at
/// the bottom. «Queued» (RFC-4): a banner, read-only lines and only «Back to draft»; «Rejected»: a
/// red banner with the reason, the fields and lines the server named, «Send again» (ADR-0139).
class OrderDraftScreen extends StatelessWidget {
  const OrderDraftScreen({
    super.key,
    this.onDetails,
    this.onCatalog,
    this.onPdf,
  });

  /// Opens «Details» of the draft.
  final VoidCallback? onDetails;

  /// Opens the catalog of the draft.
  final VoidCallback? onCatalog;

  /// Opens the PDF of the draft as the screen shows it (spec §14); null — no «PDF».
  final void Function(OrderSnapshot snapshot)? onPdf;

  void _say(BuildContext context, SnackBar bar) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(bar);
  }

  /// «Delete draft» with the confirmation of spec §6.4.
  Future<void> _delete(BuildContext context) async {
    final bloc = context.read<OrderDraftBloc>();
    if (await confirmOrderDelete(context, all: false)) {
      bloc.add(const DeleteConfirmed());
    }
  }

  @override
  Widget build(BuildContext context) => MultiBlocListener(
    listeners: [
      BlocListener<OrderDraftBloc, OrderDraftState>(
        listenWhen: (a, b) => b.pricesChanged > a.pricesChanged,
        listener: (context, _) => showDialog<void>(
          context: context,
          builder: (context) => AlertDialog(
            key: const Key('order.prices_updated'),
            title: Text(context.l10n.orderPricesUpdatedTitle),
            content: Text(context.l10n.orderPricesUpdated),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(context).pop(),
                child: Text(MaterialLocalizations.of(context).okButtonLabel),
              ),
            ],
          ),
        ),
      ),
      BlocListener<OrderDraftBloc, OrderDraftState>(
        listenWhen: (a, b) => b.notFilled > a.notFilled,
        listener: (context, _) => _say(
          context,
          SnackBar(
            key: const Key('order.details_incomplete'),
            content: Text(context.l10n.orderDetailsIncomplete),
          ),
        ),
      ),
      BlocListener<OrderDraftBloc, OrderDraftState>(
        listenWhen: (a, b) => b.saveFailed > a.saveFailed,
        listener: (context, _) => _say(
          context,
          SnackBar(
            key: const Key('order.save_failed'),
            content: Text(context.l10n.orderSaveFailed),
          ),
        ),
      ),
      BlocListener<OrderDraftBloc, OrderDraftState>(
        listenWhen: (a, b) => b.lineRemoved > a.lineRemoved,
        listener: (context, _) {
          final bloc = context.read<OrderDraftBloc>();
          _say(
            context,
            SnackBar(
              key: const Key('order.line_removed'),
              content: Text(context.l10n.orderLineRemoved),
              action: SnackBarAction(
                key: const Key('order.line_restore'),
                label: context.l10n.undo,
                onPressed: () => bloc.add(const LineRestored()),
              ),
            ),
          );
        },
      ),
      BlocListener<OrderDraftBloc, OrderDraftState>(
        listenWhen: (a, b) => b.queued > a.queued,
        listener: (context, _) => _say(
          context,
          SnackBar(
            key: const Key('order.queued_saved'),
            content: Text(context.l10n.orderQueuedSaved),
          ),
        ),
      ),
      BlocListener<OrderDraftBloc, OrderDraftState>(
        listenWhen: (a, b) =>
            a.stage != DraftStage.gone && b.stage == DraftStage.gone,
        listener: (context, state) {
          final messenger = ScaffoldMessenger.of(context);
          final l10n = context.l10n;
          final number = state.sentNumber;
          Navigator.of(context).pop();
          if (state.deleted > 0) {
            messenger
              ..hideCurrentSnackBar()
              ..showSnackBar(
                SnackBar(
                  key: const Key('order.deleted'),
                  content: Text(l10n.orderDeleted),
                ),
              );
          } else if (state.sent > 0 && number != null) {
            messenger
              ..hideCurrentSnackBar()
              ..showSnackBar(
                SnackBar(
                  key: const Key('order.sent'),
                  content: Text(l10n.orderSentNumber(number)),
                ),
              );
          }
        },
      ),
      BlocListener<OrderDraftBloc, OrderDraftState>(
        listenWhen: (a, b) => b.toCatalog > a.toCatalog,
        listener: (context, _) => onCatalog?.call(),
      ),
      BlocListener<OrderDraftBloc, OrderDraftState>(
        listenWhen: (a, b) => b.toDetails > a.toDetails,
        listener: (context, _) => onDetails?.call(),
      ),
    ],
    child: BlocBuilder<OrderDraftBloc, OrderDraftState>(
      builder: (context, state) {
        final l10n = context.l10n;
        final outlet = state.snapshot.outlet;
        final subtitle = [?outlet?.publicName, ?outlet?.address].join(' · ');
        final ready = state.stage == DraftStage.ready && state.view != null;
        return Scaffold(
          appBar: AppBar(
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(outlet?.name ?? l10n.orderDraftEntry),
                if (subtitle.isNotEmpty)
                  Text(
                    subtitle,
                    style: Theme.of(context).textTheme.bodySmall,
                    overflow: TextOverflow.ellipsis,
                  ),
              ],
            ),
            actions: [
              // «PDF» of a ready draft, a queued one too (RFC-7 «Состояния»); otherwise «Order
              // details are not filled in» (spec §6.3).
              if (ready && onPdf != null)
                TestId(
                  'order.pdf',
                  child: IconButton(
                    key: const Key('order.pdf'),
                    tooltip: l10n.orderPdf,
                    icon: const Icon(SfaIcons.document),
                    onPressed: () => state.snapshot.complete
                        ? onPdf!(state.snapshot)
                        : _say(
                            context,
                            SnackBar(
                              key: const Key('order.details_incomplete'),
                              content: Text(l10n.orderDetailsIncomplete),
                            ),
                          ),
                  ),
                ),
              // A queued order is not deleted (RFC-4: it is already sent for the worker).
              if (ready && !state.snapshot.queued)
                PopupMenuButton<void>(
                  icon: Icon(SfaIcons.more(Theme.of(context).platform)),
                  key: const Key('order.menu'),
                  tooltip: l10n.orderDraftActions,
                  itemBuilder: (_) => [
                    PopupMenuItem<void>(
                      key: const Key('order.delete'),
                      onTap: () => _delete(context),
                      child: Text(l10n.orderDeleteDraft),
                    ),
                  ],
                ),
            ],
          ),
          body: switch (state.stage) {
            DraftStage.loading => const Center(
              child: CircularProgressIndicator(),
            ),
            DraftStage.catalogUnavailable => Padding(
              padding: const EdgeInsets.all(SfaSpacing.l),
              child: StatusMessage(
                key: const Key('order.catalog_unavailable'),
                status: SfaStatus.warning,
                text: l10n.orderCatalogUnavailable,
              ),
            ),
            DraftStage.ready when state.view != null => _Body(
              state: state,
              onDetails: onDetails,
            ),
            DraftStage.ready => const Center(
              child: CircularProgressIndicator(),
            ),
            DraftStage.gone => const SizedBox.shrink(),
          },
          bottomNavigationBar: !ready
              ? null
              : state.snapshot.queued
              ? BottomActionBar(
                  child: TestId(
                    'order.unqueue',
                    child: OutlinedButton.icon(
                      key: const Key('order.unqueue'),
                      // Not while its send is in flight (RFC-7 «Состояния»).
                      onPressed: state.snapshot.sending
                          ? null
                          : () => context.read<OrderDraftBloc>().add(
                              const UnqueueTapped(),
                            ),
                      icon: const Icon(SfaIcons.undo),
                      label: Text(
                        state.snapshot.sending
                            ? l10n.orderSending
                            : l10n.orderUnqueue,
                      ),
                    ),
                  ),
                )
              : BottomActionBar(
                  child: Row(
                    children: [
                      Expanded(
                        child: TestId(
                          'order.add_products',
                          child: FilledButton.tonalIcon(
                            key: const Key('order.add_products'),
                            onPressed: () => context.read<OrderDraftBloc>().add(
                              const AddProductsTapped(),
                            ),
                            icon: const Icon(SfaIcons.add),
                            label: Text(l10n.orderAddProducts),
                          ),
                        ),
                      ),
                      const SizedBox(width: SfaSpacing.s),
                      Expanded(
                        flex: 2,
                        child: TestId(
                          'order.send',
                          child: FilledButton(
                            key: const Key('order.send'),
                            // Off while the draft cannot be sent (spec §6.3).
                            onPressed: state.snapshot.sendable
                                ? () => context.read<OrderDraftBloc>().add(
                                    const SendTapped(),
                                  )
                                : null,
                            child: Text(
                              state.snapshot.status == OrderDraftStatus.rejected
                                  ? l10n.orderSendAgain
                                  : l10n.orderSend,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
        );
      },
    ),
  );
}

class _Body extends StatelessWidget {
  const _Body({required this.state, required this.onDetails});

  final OrderDraftState state;
  final VoidCallback? onDetails;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final view = state.view!;
    final snapshot = state.snapshot;
    return ListView(
      key: const Key('order.draft'),
      padding: const EdgeInsets.all(SfaSpacing.l),
      children: [
        if (snapshot.queued)
          _Banner(
            key: const Key('order.queued_banner'),
            status: SfaStatus.pending,
            title: l10n.orderStatusQueued,
            text: l10n.orderQueuedText,
          ),
        if (snapshot.refusal case final refusal?)
          _Banner(
            key: const Key('order.rejected_banner'),
            status: SfaStatus.error,
            title: l10n.orderRejectedTitle,
            text: orderRefusalText(context, refusal, snapshot.draft!),
          ),
        if (snapshot.status == OrderDraftStatus.draft &&
            snapshot.draft!.sendAttempted)
          _Banner(
            key: const Key('order.maybe_received'),
            status: SfaStatus.warning,
            text: l10n.orderMaybeReceived,
          ),
        // A queued order is frozen: its details are not opened for editing.
        _DetailsCard(
          snapshot: snapshot,
          onTap: snapshot.queued ? null : onDetails,
        ),
        if (StockGroup.values.every((g) => state.linesOf(g).isEmpty))
          Padding(
            padding: const EdgeInsets.symmetric(vertical: SfaSpacing.xl),
            child: Column(
              children: [
                Text(
                  l10n.orderDraftEmpty,
                  key: const Key('order.draft_empty'),
                  style: text.titleMedium,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: SfaSpacing.xs),
                Text(l10n.orderDraftEmptyHint, textAlign: TextAlign.center),
              ],
            ),
          )
        else ...[
          for (final group in StockGroup.values)
            if (state.linesOf(group) case final lines when lines.isNotEmpty)
              ..._group(context, group, lines),
          _TotalsCard(view: view, projectRate: snapshot.settings.vatRate),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.xs),
            child: Text(
              l10n.orderDraftHint,
              style: text.bodySmall?.copyWith(
                color: SfaColors.of(context).textSecondary,
              ),
            ),
          ),
        ],
      ],
    );
  }

  List<Widget> _group(
    BuildContext context,
    StockGroup group,
    List<DraftLine> lines,
  ) {
    final l10n = context.l10n;
    final colors = SfaColors.of(context);
    final (title, status) = switch (group) {
      StockGroup.added => (l10n.orderGroupAdded, SfaStatus.success),
      StockGroup.partial => (l10n.orderGroupPartial, SfaStatus.warning),
      StockGroup.outOfStock => (l10n.orderGroupOut, SfaStatus.error),
    };
    final color = status.color(colors);
    return [
      Padding(
        key: Key('order.group.${group.name}'),
        padding: const EdgeInsets.fromLTRB(
          SfaSpacing.xs,
          SfaSpacing.m,
          SfaSpacing.xs,
          SfaSpacing.s,
        ),
        child: Row(
          children: [
            Icon(status.icon, size: SfaSize.iconSmall, color: color),
            const SizedBox(width: SfaSpacing.xs),
            Text(
              l10n.orderGroupTitle(title, lines.length),
              style: Theme.of(context).textTheme.labelLarge
                  ?.copyWith(color: color),
            ),
          ],
        ),
      ),
      for (final l in lines)
        _LineCard(
          line: l,
          group: group,
          status: status,
          snapshot: state.snapshot,
        ),
    ];
  }
}

/// The details in short: contract and warehouse, delivery date, price type and discount; a date
/// that cannot be sent is highlighted (spec §6.3).
class _DetailsCard extends StatelessWidget {
  const _DetailsCard({required this.snapshot, required this.onTap});

  final OrderSnapshot snapshot;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final colors = SfaColors.of(context);
    final draft = snapshot.draft!;
    final date = draft.deliveryDate;
    final issue = snapshot.dateIssue;
    final first = [
      ?snapshot.contract?.name,
      ?snapshot.warehouse?.name,
    ].join(' · ');
    final second = [
      if (date != null) l10n.orderDraftDelivery(_shortDate(context, date)),
      ?snapshot.priceList(draft.priceListId)?.name,
      if (snapshot.settings.discountEdit && draft.discount != null)
        l10n.orderDiscountOff(
          draft.discount!.replaceAll('.', decimalSeparator(context)),
        ),
    ].join(' · ');
    return Card(
      key: const Key('order.details_card'),
      child: ListTile(
        onTap: onTap,
        title: Text(l10n.orderDraftDetails, style: text.labelLarge),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(first.isEmpty ? l10n.orderDetailsIncomplete : first),
            if (second.isNotEmpty)
              Text(
                second,
                style: issue == null ? null : TextStyle(color: colors.error),
              ),
            if (issue != null)
              Text(
                issue == DeliveryDateIssue.closed
                    ? l10n.orderDateClosed
                    : l10n.orderDateNotFuture,
                key: const Key('order.draft_date_issue'),
                style: TextStyle(color: colors.error),
              ),
            // What the server said about the fields (RFC-4 «Отклонён»: highlighted where it is).
            for (final cause in snapshot.refusal?.fieldCauses ?? const [])
              Text(
                orderFieldCauseText(context, cause),
                key: Key('order.field_cause.${cause.field}'),
                style: TextStyle(color: colors.error),
              ),
          ],
        ),
        trailing: onTap == null
            ? null
            : const Icon(SfaIcons.next, size: SfaSize.icon),
      ),
    );
  }
}

/// A delivery date as on the mock-up: «Thu, 13 Nov», «чт, 13.11».
String _shortDate(BuildContext context, String date) {
  final locale = Localizations.localeOf(context).toLanguageTag();
  final pattern = Localizations.localeOf(context).languageCode == 'ru'
      ? 'EEE, dd.MM'
      : 'EEE, d MMM';
  return DateFormat(pattern, locale).format(DateTime.parse(date));
}

/// A line (spec §10): name and code, unit price, the line discount, «48 of 240 in stock», sum and
/// VAT; «Unavailable» instead of the price and sum when the catalog has none (spec R-DATA-7).
class _LineCard extends StatelessWidget {
  const _LineCard({
    required this.line,
    required this.group,
    required this.status,
    required this.snapshot,
  });

  final DraftLine line;
  final StockGroup group;
  final SfaStatus status;
  final OrderSnapshot snapshot;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final colors = SfaColors.of(context);
    final currency = snapshot.view?.currency ?? '';
    final item = line.item;
    final row = line.line;
    final totals = line.totals;
    final price = line.price;
    final quantity = row.quantity;
    final stock = line.stock;
    final color = status.color(colors);
    final details = [
      ?item?.product.externalCode,
      if (price != null) formatOrderMoney(context, price, currency),
      if (snapshot.settings.discountEdit && row.discount != null)
        formatOrderDiscount(context, row.discount!),
    ].join(' · ');
    final bloc = context.read<OrderDraftBloc>();
    final frozen = snapshot.queued;
    final causes = snapshot.refusal?.lineCauses(row.productId) ?? const [];
    return Dismissible(
      key: Key('order.line.${row.productId}'),
      // A queued order is read only (RFC-4 «В очереди»).
      direction: frozen ? DismissDirection.none : DismissDirection.endToStart,
      background: DecoratedBox(
        decoration: BoxDecoration(
          color: colors.error,
          borderRadius: BorderRadius.circular(SfaRadius.card),
        ),
        child: Align(
          alignment: AlignmentDirectional.centerEnd,
          child: Padding(
            padding: const EdgeInsets.all(SfaSpacing.l),
            child: Icon(SfaIcons.delete, color: colors.onAccent),
          ),
        ),
      ),
      onDismissed: (_) => bloc.add(LineRemoved(row.productId)),
      child: Card(
        margin: const EdgeInsets.only(bottom: SfaSpacing.s),
        child: InkWell(
          borderRadius: BorderRadius.circular(SfaRadius.card),
          onTap: item == null || frozen
              ? null
              : () => openQuantity(
                  context,
                  snapshot.form([snapshot.pick(item)]),
                  (changes) => bloc.add(DraftLinesSaved(changes)),
                ),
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
                        item?.product.name ?? l10n.orderProductGone,
                        style: text.titleSmall,
                      ),
                    ),
                    const SizedBox(width: SfaSpacing.s),
                    if (line.unavailable || totals == null)
                      Row(
                        key: Key('order.unavailable.${row.productId}'),
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            SfaStatus.error.icon,
                            size: SfaSize.iconSmall,
                            color: colors.error,
                          ),
                          const SizedBox(width: SfaSpacing.xs),
                          Text(
                            l10n.orderUnavailable,
                            style: text.titleSmall?.copyWith(
                              color: colors.error,
                            ),
                          ),
                        ],
                      )
                    else
                      Text(
                        formatOrderMoney(context, totals.sum, currency),
                        key: Key('order.line_sum.${row.productId}'),
                        style: text.titleSmall,
                      ),
                  ],
                ),
                const SizedBox(height: SfaSpacing.xs),
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        details,
                        style: text.bodySmall?.copyWith(
                          color: colors.textSecondary,
                        ),
                      ),
                    ),
                    if (totals != null)
                      Text(
                        l10n.orderLineVat(
                          totals.vat.replaceAll('.', decimalSeparator(context)),
                        ),
                        style: text.bodySmall?.copyWith(
                          color: colors.textSecondary,
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: SfaSpacing.xs),
                Text(
                  switch (group) {
                    StockGroup.added => l10n.orderLineStockOk(quantity, stock),
                    StockGroup.partial => l10n.orderLineStockPartial(
                      quantity,
                      stock,
                    ),
                    StockGroup.outOfStock => l10n.orderLineStockOut(quantity),
                  },
                  key: Key('order.line_stock.${row.productId}'),
                  style: text.labelMedium?.copyWith(color: color),
                ),
                for (final cause in causes)
                  Padding(
                    padding: const EdgeInsets.only(top: SfaSpacing.xs),
                    child: Text(
                      orderLineCauseText(context, cause),
                      key: Key('order.line_cause.${row.productId}'),
                      style: text.bodySmall?.copyWith(color: colors.error),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Totals of the order (spec §10, §11.5): items, pieces, VAT and sum; unavailable lines are not in
/// them (spec R-DATA-7).
class _TotalsCard extends StatelessWidget {
  const _TotalsCard({required this.view, required this.projectRate});

  final DraftView view;

  /// VAT rate of the project, %.
  final String? projectRate;

  /// The one rate of every line, shown with «VAT» as on the mock-up; null — rates differ.
  String? get vatRate {
    final rates = {
      for (final l in view.lines)
        if (!l.unavailable) l.item?.product.vatRate ?? projectRate,
    };
    return rates.length == 1 ? rates.single : null;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final totals = view.totals;
    final currency = view.currency;
    String money(String? amount) => amount == null || currency == null
        ? '—'
        : formatOrderMoney(context, amount, currency);
    Widget cell(String label, String value, Key key, {bool big = false}) =>
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: text.bodySmall),
            Text(
              value,
              key: key,
              style: big ? text.titleLarge : text.titleMedium,
            ),
          ],
        );
    return Card(
      key: const Key('order.totals'),
      margin: const EdgeInsets.only(top: SfaSpacing.s, bottom: SfaSpacing.m),
      child: Padding(
        padding: const EdgeInsets.all(SfaSpacing.l),
        child: Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: cell(
                    l10n.orderTotalsItems,
                    '${totals?.lineCount ?? 0}',
                    const Key('order.totals.items'),
                  ),
                ),
                Expanded(
                  child: cell(
                    l10n.orderTotalsPieces,
                    '${totals?.totalQuantity ?? 0}',
                    const Key('order.totals.pieces'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: SfaSpacing.s),
            Row(
              children: [
                Expanded(
                  child: cell(
                    switch (vatRate) {
                      final rate? => l10n.orderTotalsVatRate(
                        rate.replaceAll('.', decimalSeparator(context)),
                      ),
                      null => l10n.orderTotalsVat,
                    },
                    money(totals?.totalVat),
                    const Key('order.totals.vat'),
                  ),
                ),
                Expanded(
                  child: cell(
                    l10n.orderTotalsSum,
                    money(totals?.totalSum),
                    const Key('order.totals.sum'),
                    big: true,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// A banner over the draft (RFC-4 «В очереди», «Отклонён»): icon, title and text in the color of
/// [status] on its tint.
class _Banner extends StatelessWidget {
  const _Banner({
    super.key,
    required this.status,
    required this.text,
    this.title,
  });

  final SfaStatus status;
  final String? title;
  final String text;

  @override
  Widget build(BuildContext context) {
    final color = status.color(SfaColors.of(context));
    final textTheme = Theme.of(context).textTheme;
    return Semantics(
      liveRegion: true,
      child: Card(
        color: color.withValues(alpha: 0.12),
        margin: const EdgeInsets.only(bottom: SfaSpacing.m),
        child: Padding(
          padding: const EdgeInsets.all(SfaSpacing.l),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(status.icon, color: color, size: SfaSize.icon),
              const SizedBox(width: SfaSpacing.m),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (title case final title?)
                      Text(
                        title,
                        style: textTheme.titleMedium?.copyWith(color: color),
                      ),
                    Text(
                      text,
                      style: textTheme.bodyMedium?.copyWith(color: color),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
