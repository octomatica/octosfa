import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart' show DateFormat;

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/db/database.dart' show OrderDraftStatus;
import '../../data/orders.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/test_id.dart';
import 'order_entry.dart';
import 'order_format.dart';
import 'order_messages.dart';
import 'sent_order_screen.dart';

/// The «Orders» tab (RFC-4 «Заказы»): segments «Drafts · N» and «Sent». Drafts — the latest
/// changed first, with their status («Draft», «Queued», «Rejected» with the reason), items and sum;
/// «⋮» of a card opens or deletes it (a queued one is not deleted), «⋮» above — «Delete all
/// drafts». Sent — the accepted orders on the phone by date, the latest first; they open without
/// the network. Shown while the user may order (`settings.orders.enabled`).
class OrdersTab extends StatefulWidget {
  const OrdersTab({super.key, required this.session, required this.work});

  final Session session;
  final FieldWork work;

  @override
  State<OrdersTab> createState() => _OrdersTabState();
}

enum _Segment { drafts, sent }

class _OrdersTabState extends State<OrdersTab> {
  late final Stream<List<DraftSummary>>? _drafts = widget.work.orders
      ?.watchDrafts(widget.session.user.id, widget.session.project.id);
  late final Stream<List<SentOrder>>? _sent = widget.work.orders?.watchSent();
  _Segment _segment = _Segment.drafts;

  Future<void> _deleteAll() async {
    final orders = widget.work.orders;
    if (orders == null) return;
    if (await confirmOrderDelete(context, all: true)) {
      await orders.deleteAllDrafts(widget.session.user.id);
    }
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<List<DraftSummary>>(
    stream: _drafts,
    builder: (context, snapshot) {
      final drafts = snapshot.data;
      if (drafts == null) return const SizedBox.shrink();
      final l10n = context.l10n;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(
              SfaSpacing.l,
              SfaSpacing.m,
              SfaSpacing.s,
              0,
            ),
            child: Row(
              children: [
                Expanded(
                  child: SegmentedButton<_Segment>(
                    key: const Key('orders.segments'),
                    showSelectedIcon: false,
                    segments: [
                      ButtonSegment(
                        value: _Segment.drafts,
                        label: Text(
                          l10n.ordersDrafts(drafts.length),
                          key: const Key('orders.segment.drafts'),
                        ),
                      ),
                      ButtonSegment(
                        value: _Segment.sent,
                        label: TestId(
                          'orders.segment.sent',
                          child: Text(
                            l10n.ordersSent,
                            key: const Key('orders.segment.sent'),
                          ),
                        ),
                      ),
                    ],
                    selected: {_segment},
                    onSelectionChanged: (s) =>
                        setState(() => _segment = s.single),
                  ),
                ),
                PopupMenuButton<void>(
                  icon: Icon(SfaIcons.more(Theme.of(context).platform)),
                  key: const Key('orders.menu'),
                  tooltip: l10n.ordersMore,
                  itemBuilder: (_) => [
                    PopupMenuItem<void>(
                      key: const Key('orders.delete_all'),
                      enabled: drafts.any(
                        (d) => d.draft.status != OrderDraftStatus.queued,
                      ),
                      onTap: () => unawaited(_deleteAll()),
                      child: Text(l10n.ordersDeleteAll),
                    ),
                  ],
                ),
              ],
            ),
          ),
          Expanded(
            child: switch (_segment) {
              _Segment.drafts => _Drafts(
                session: widget.session,
                work: widget.work,
                drafts: drafts,
              ),
              _Segment.sent => StreamBuilder<List<SentOrder>>(
                stream: _sent,
                builder: (context, snapshot) => _Sent(
                  session: widget.session,
                  work: widget.work,
                  orders: snapshot.data,
                ),
              ),
            },
          ),
        ],
      );
    },
  );
}

class _Drafts extends StatelessWidget {
  const _Drafts({
    required this.session,
    required this.work,
    required this.drafts,
  });

  final Session session;
  final FieldWork work;
  final List<DraftSummary> drafts;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return ListView(
      key: const Key('orders.drafts'),
      padding: const EdgeInsets.all(SfaSpacing.l),
      children: [
        if (drafts.isEmpty)
          Text(l10n.ordersEmpty, key: const Key('orders.empty')),
        for (final d in drafts)
          _DraftCard(session: session, work: work, summary: d),
        const SizedBox(height: SfaSpacing.s),
        Text(
          l10n.ordersHint,
          style: Theme.of(context).textTheme.bodySmall
              ?.copyWith(color: SfaColors.of(context).textSecondary),
        ),
      ],
    );
  }
}

class _DraftCard extends StatelessWidget {
  const _DraftCard({
    required this.session,
    required this.work,
    required this.summary,
  });

  final Session session;
  final FieldWork work;
  final DraftSummary summary;

  void _open(BuildContext context) => unawaited(
    openOrder(
      context,
      userId: session.user.id,
      projectId: session.project.id,
      work: work,
      outletId: summary.draft.outletId,
    ),
  );

  Future<void> _delete(BuildContext context) async {
    final orders = work.orders;
    if (orders == null) return;
    final messenger = ScaffoldMessenger.of(context);
    final deleted = context.l10n.orderDeleted;
    if (!await confirmOrderDelete(context, all: false)) return;
    if (await orders.deleteDraft(session.user.id, summary.draft.outletId)) {
      messenger
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(key: const Key('order.deleted'), content: Text(deleted)),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final colors = SfaColors.of(context);
    final text = Theme.of(context).textTheme;
    final outlet = summary.outlet;
    final total = summary.total;
    final currency = summary.currency;
    final draft = summary.draft;
    final outletId = draft.outletId;
    final (status, icon, word) = switch (draft.status) {
      OrderDraftStatus.draft => (null, SfaIcons.draft, l10n.orderStatusDraft),
      OrderDraftStatus.queued => (
        SfaStatus.pending,
        SfaStatus.pending.icon,
        l10n.orderStatusQueued,
      ),
      OrderDraftStatus.rejected => (
        SfaStatus.error,
        SfaStatus.error.icon,
        l10n.orderStatusRejected,
      ),
    };
    final color = status?.color(colors) ?? colors.textSecondary;
    final note = switch (summary.refusal) {
      final refusal? => orderRefusalText(context, refusal, draft),
      null when draft.status == OrderDraftStatus.queued => l10n.orderQueuedNote,
      null => null,
    };
    final address = [?outlet?.publicName, ?outlet?.address].join(' · ');
    return Card(
      key: Key('orders.draft.$outletId'),
      margin: const EdgeInsets.only(bottom: SfaSpacing.s),
      child: InkWell(
        borderRadius: BorderRadius.circular(SfaRadius.card),
        onTap: () => _open(context),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            SfaSpacing.l,
            SfaSpacing.m,
            SfaSpacing.xs,
            SfaSpacing.m,
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      outlet?.name ?? l10n.orderOutletGone,
                      style: text.titleMedium,
                    ),
                    if (address.isNotEmpty)
                      Text(
                        address,
                        style: text.bodyMedium?.copyWith(
                          color: colors.textSecondary,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                    const SizedBox(height: SfaSpacing.xs),
                    Wrap(
                      spacing: SfaSpacing.s,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Row(
                          key: Key('orders.status.$outletId'),
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(icon, size: SfaSize.iconSmall, color: color),
                            const SizedBox(width: SfaSpacing.xs),
                            Text(
                              word,
                              style: text.labelLarge?.copyWith(color: color),
                            ),
                          ],
                        ),
                        if (total != null && currency != null)
                          Text(
                            l10n.orderEntrySummary(
                              summary.lines,
                              formatOrderMoney(context, total, currency),
                            ),
                            style: text.labelMedium?.copyWith(
                              color: colors.textSecondary,
                            ),
                          ),
                      ],
                    ),
                    if (note != null)
                      Text(
                        note,
                        key: Key('orders.note.$outletId'),
                        style: text.bodyMedium?.copyWith(
                          color: status == SfaStatus.error
                              ? colors.error
                              : colors.textSecondary,
                        ),
                      ),
                  ],
                ),
              ),
              PopupMenuButton<void>(
                icon: Icon(SfaIcons.more(Theme.of(context).platform)),
                key: Key('orders.draft_menu.$outletId'),
                tooltip: l10n.orderDraftActions,
                itemBuilder: (_) => [
                  PopupMenuItem<void>(
                    key: Key('orders.open.$outletId'),
                    onTap: () => _open(context),
                    child: Text(l10n.orderOpen),
                  ),
                  // A queued order is not deleted (RFC-4).
                  if (draft.status != OrderDraftStatus.queued)
                    PopupMenuItem<void>(
                      key: Key('orders.delete.$outletId'),
                      onTap: () => unawaited(_delete(context)),
                      child: Text(l10n.orderDelete),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// «Sent» (spec §13.2): by the day the order was accepted, the latest first.
class _Sent extends StatelessWidget {
  const _Sent({
    required this.session,
    required this.work,
    required this.orders,
  });

  final Session session;
  final FieldWork work;
  final List<SentOrder>? orders;

  @override
  Widget build(BuildContext context) {
    final orders = this.orders;
    if (orders == null) return const SizedBox.shrink();
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final colors = SfaColors.of(context);
    final now = work.clock();
    final children = <Widget>[];
    String? day;
    for (final o in orders) {
      final label = sentDayLabel(context, o.order.acceptedAt, now);
      if (label != day) {
        day = label;
        children.add(
          Padding(
            padding: const EdgeInsets.fromLTRB(
              SfaSpacing.xs,
              SfaSpacing.m,
              SfaSpacing.xs,
              SfaSpacing.s,
            ),
            child: Text(
              label,
              style: text.labelLarge?.copyWith(color: colors.textSecondary),
            ),
          ),
        );
      }
      children.add(_SentCard(session: session, work: work, sent: o));
    }
    return ListView(
      key: const Key('orders.sent'),
      padding: const EdgeInsets.all(SfaSpacing.l),
      children: [
        if (orders.isEmpty)
          Text(l10n.ordersSentEmpty, key: const Key('orders.sent_empty')),
        ...children,
        const SizedBox(height: SfaSpacing.s),
        Text(
          l10n.ordersSentHint,
          style: text.bodySmall?.copyWith(color: colors.textSecondary),
        ),
      ],
    );
  }
}

/// «Today, 11 November», «Yesterday, 10 November» or the date, of the phone's day of [at].
String sentDayLabel(BuildContext context, DateTime at, DateTime now) {
  final locale = Localizations.localeOf(context).toLanguageTag();
  final local = at.toLocal();
  final day = DateTime(local.year, local.month, local.day);
  final today = DateTime(now.year, now.month, now.day);
  final date = MaterialLocalizations.of(context).formatMediumDate(local);
  final long = DateFormat('d MMMM', locale).format(local);
  final l10n = context.l10n;
  if (day == today) return l10n.orderSentToday(long);
  if (day == today.subtract(const Duration(days: 1))) {
    return l10n.orderSentYesterday(long);
  }
  return date;
}

class _SentCard extends StatelessWidget {
  const _SentCard({
    required this.session,
    required this.work,
    required this.sent,
  });

  final Session session;
  final FieldWork work;
  final SentOrder sent;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final colors = SfaColors.of(context);
    final order = sent.order;
    final id = order.id.toLowerCase();
    return Card(
      key: Key('orders.sent.$id'),
      margin: const EdgeInsets.only(bottom: SfaSpacing.s),
      child: InkWell(
        borderRadius: BorderRadius.circular(SfaRadius.card),
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute<void>(
            builder: (_) =>
                SentOrderScreen(session: session, work: work, orderId: id),
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.all(SfaSpacing.l),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      sent.outlet?.name ?? l10n.orderOutletGone,
                      style: text.titleMedium,
                    ),
                    if (sent.outlet?.address case final address?)
                      Text(
                        address,
                        style: text.bodyMedium?.copyWith(
                          color: colors.textSecondary,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                    Text(
                      l10n.orderSentMeta(
                        orderShortDate(context, order.deliveryDate),
                        order.lineCount,
                      ),
                      style: text.labelMedium?.copyWith(
                        color: colors.textSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    formatServerMoney(context, order.totalSum, order.currency),
                    key: Key('orders.sent_sum.$id'),
                    style: text.titleMedium,
                  ),
                  Text(
                    l10n.orderNumber(order.number),
                    key: Key('orders.sent_number.$id'),
                    style: text.labelMedium?.copyWith(
                      color: colors.textSecondary,
                    ),
                  ),
                ],
              ),
              Icon(SfaIcons.next, color: colors.textSecondary),
            ],
          ),
        ),
      ),
    );
  }
}
