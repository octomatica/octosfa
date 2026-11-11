import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/field_work.dart';
import '../../auth/session.dart';
import '../../data/orders.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import 'order_entry.dart';

/// The «Orders» tab (RFC-4 «Заказы»): the drafts of the user, the latest changed first; a card
/// opens its draft (spec §3.2). Shown while the user may order (`settings.orders.enabled`).
class OrdersTab extends StatefulWidget {
  const OrdersTab({super.key, required this.session, required this.work});

  final Session session;
  final FieldWork work;

  @override
  State<OrdersTab> createState() => _OrdersTabState();
}

class _OrdersTabState extends State<OrdersTab> {
  late final Stream<List<DraftSummary>>? _drafts = widget.work.orders
      ?.watchDrafts(widget.session.user.id, widget.session.project.id);
  String? _currency;

  @override
  void initState() {
    super.initState();
    unawaited(() async {
      final config = await widget.work.data.currentConfig(
        widget.session.project.id,
      );
      if (mounted) setState(() => _currency = config?.config.currency);
    }());
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<List<DraftSummary>>(
    stream: _drafts,
    builder: (context, snapshot) {
      final drafts = snapshot.data;
      if (drafts == null) return const SizedBox.shrink();
      final l10n = context.l10n;
      final text = Theme.of(context).textTheme;
      return ListView(
        key: const Key('orders.drafts'),
        padding: const EdgeInsets.all(SfaSpacing.l),
        children: [
          Text(l10n.ordersDrafts(drafts.length), style: text.titleMedium),
          const SizedBox(height: SfaSpacing.s),
          if (drafts.isEmpty)
            Text(l10n.ordersEmpty, key: const Key('orders.empty')),
          for (final d in drafts)
            _DraftCard(
              session: widget.session,
              work: widget.work,
              summary: d,
              currency: _currency,
            ),
        ],
      );
    },
  );
}

class _DraftCard extends StatelessWidget {
  const _DraftCard({
    required this.session,
    required this.work,
    required this.summary,
    required this.currency,
  });

  final Session session;
  final FieldWork work;
  final DraftSummary summary;
  final String? currency;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final outlet = summary.outlet;
    final total = summary.total;
    return Card(
      key: Key('orders.draft.${summary.draft.outletId}'),
      margin: const EdgeInsets.only(bottom: SfaSpacing.s),
      child: ListTile(
        title: Text(outlet?.name ?? summary.draft.outletId),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (outlet?.publicName case final name?) Text(name),
            if (outlet?.address case final address?) Text(address),
            Row(
              children: [
                const Icon(Icons.edit_note_outlined, size: SfaSize.iconSmall),
                const SizedBox(width: SfaSpacing.xs),
                Text(l10n.orderStatusDraft),
              ],
            ),
            if (total != null && currency != null)
              Text(
                l10n.orderEntrySummary(
                  summary.lines,
                  formatOrderMoney(context, total, currency!),
                ),
              ),
          ],
        ),
        onTap: () => unawaited(
          openOrder(
            context,
            userId: session.user.id,
            projectId: session.project.id,
            work: work,
            outletId: summary.draft.outletId,
          ),
        ),
      ),
    );
  }
}
