import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../app/field_work.dart';
import '../../data/orders.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/test_id.dart';
import 'order_catalog_bloc.dart';
import 'order_catalog_screen.dart';
import 'order_details_bloc.dart';
import 'order_format.dart';

export 'order_format.dart' show formatOrderMoney;
import 'order_details_screen.dart';
import 'order_draft_bloc.dart';
import 'order_draft_screen.dart';
import 'order_document.dart';
import 'order_pdf_screen.dart';

/// Opens the order draft of [outletId] (spec §3.2): the draft screen, created the first time; a
/// new or incomplete draft opens on its details on top (ADR-0138 p. 8). From a visit in progress,
/// [visitId] is that visit (ADR-0137 p. 4).
Future<void> openOrder(
  BuildContext context, {
  required String userId,
  required String projectId,
  required FieldWork work,
  required String outletId,
  String? visitId,
}) {
  final navigator = Navigator.of(context);
  final orders = work.orders!;

  Route<void> catalog() => MaterialPageRoute<void>(
    builder: (_) => BlocProvider(
      create: (_) => OrderCatalogBloc(
        orders: orders,
        outlet: work.data.outlet,
        userId: userId,
        projectId: projectId,
        outletId: outletId,
        clock: work.clock,
      )..add(const CatalogOpened()),
      child: const OrderCatalogScreen(),
    ),
  );

  Route<void>? details;
  void openDetails() {
    if (details?.isActive ?? false) return;
    final route = details = MaterialPageRoute<void>(
      builder: (_) => BlocProvider(
        create: (_) => OrderDetailsBloc(
          orders: orders,
          outlet: work.data.outlet,
          userId: userId,
          projectId: projectId,
          outletId: outletId,
          newId: work.newId,
          clock: work.clock,
          visitId: visitId,
        )..add(const DetailsOpened()),
        // «To products» goes back to the draft and on to its catalog: back from the catalog is
        // the draft (RFC-4 «Каталог»).
        child: OrderDetailsScreen(
          onToProducts: () {
            final current = details;
            if (current != null && current.isActive) {
              navigator.removeRoute(current);
            }
            unawaited(navigator.push(catalog()));
          },
        ),
      ),
    );
    unawaited(navigator.push(route));
  }

  return navigator.push(
    MaterialPageRoute<void>(
      builder: (_) => BlocProvider(
        create: (_) => OrderDraftBloc(
          orders: orders,
          outlet: work.data.outlet,
          userId: userId,
          projectId: projectId,
          outletId: outletId,
          newId: work.newId,
          clock: work.clock,
          visitId: visitId,
        )..add(const DraftOpened()),
        child: OrderDraftScreen(
          onDetails: openDetails,
          onCatalog: () => unawaited(navigator.push(catalog())),
          onPdf: (snapshot) async {
            // «Responsible» is the signed-in worker (spec §14).
            final responsible = await orders.userName(userId) ?? '';
            await navigator.push(
              MaterialPageRoute<void>(
                builder: (_) => OrderPdfScreen(
                  share: work.fileShare,
                  view: work.pdfView,
                  document: (context) => draftDocument(
                    context,
                    snapshot,
                    responsible: responsible,
                    now: work.clock(),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    ),
  );
}

/// «Create order» of an outlet, or «Order draft» with its items and sum when there is one (RFC-4
/// «Заказы» «Вход»): in the outlet card and on the overview of a visit in progress ([visitId]).
/// Nothing while the user may not order or the outlet has no contract and no draft (spec §3.1).
class OrderEntryButton extends StatefulWidget {
  const OrderEntryButton({
    super.key,
    required this.userId,
    required this.projectId,
    required this.work,
    required this.outletId,
    this.visitId,
    this.leading = const SizedBox.shrink(),
  });

  final String userId;
  final String projectId;
  final FieldWork work;
  final String outletId;
  final String? visitId;

  /// Shown above the button only when there is one (a gap, a title).
  final Widget leading;

  @override
  State<OrderEntryButton> createState() => _OrderEntryButtonState();
}

class _OrderEntryButtonState extends State<OrderEntryButton> {
  late final Stream<OrderEntry?>? _entry = widget.work.orders?.watchEntry(
    widget.userId,
    widget.projectId,
    widget.outletId,
  );

  @override
  Widget build(BuildContext context) => StreamBuilder<OrderEntry?>(
    stream: _entry,
    builder: (context, snapshot) {
      final entry = snapshot.data;
      if (entry == null) return const SizedBox.shrink();
      final l10n = context.l10n;
      final draft = entry.draft;
      final total = entry.total;
      final currency = entry.currency;
      void open() => unawaited(
        openOrder(
          context,
          userId: widget.userId,
          projectId: widget.projectId,
          work: widget.work,
          outletId: widget.outletId,
          visitId: widget.visitId,
        ),
      );
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          widget.leading,
          TestId(
            'order.entry',
            child: FilledButton.tonal(
              key: const Key('order.entry'),
              onPressed: open,
              child: draft == null
                  ? Text(l10n.orderCreate)
                  : Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(l10n.orderDraftEntry),
                        if (total != null && currency != null)
                          Text(
                            l10n.orderEntrySummary(
                              entry.lines,
                              formatOrderMoney(context, total, currency),
                            ),
                            key: const Key('order.entry.summary'),
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                      ],
                    ),
            ),
          ),
        ],
      );
    },
  );
}

/// The «Order» card on the overview of a visit in progress (RFC-4 «Заказы» «Вход»): the order
/// button of the outlet and «No. N · sum» of an order the server accepted from this visit. It
/// does not keep the visit from finishing.
class VisitOrderCard extends StatefulWidget {
  const VisitOrderCard({
    super.key,
    required this.userId,
    required this.projectId,
    required this.work,
    required this.outletId,
    required this.visitId,
  });

  final String userId;
  final String projectId;
  final FieldWork work;
  final String outletId;
  final String visitId;

  @override
  State<VisitOrderCard> createState() => _VisitOrderCardState();
}

class _VisitOrderCardState extends State<VisitOrderCard> {
  late final Stream<AcceptedOrder?>? _accepted = widget.work.orders
      ?.watchVisitOrder(widget.visitId);

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return StreamBuilder<AcceptedOrder?>(
      stream: _accepted,
      builder: (context, snapshot) {
        final accepted = snapshot.data;
        final title = Padding(
          padding: const EdgeInsets.only(bottom: SfaSpacing.s),
          child: Text(context.l10n.orderVisitCard, style: text.titleMedium),
        );
        return Padding(
          padding: const EdgeInsets.only(bottom: SfaSpacing.s),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (accepted != null) ...[
                title,
                Text(
                  context.l10n.orderAccepted(
                    accepted.number,
                    formatOrderMoney(
                      context,
                      accepted.totalSum,
                      accepted.currency,
                    ),
                  ),
                  key: const Key('order.accepted'),
                ),
                const SizedBox(height: SfaSpacing.s),
              ],
              OrderEntryButton(
                userId: widget.userId,
                projectId: widget.projectId,
                work: widget.work,
                outletId: widget.outletId,
                visitId: widget.visitId,
                leading: accepted == null ? title : const SizedBox.shrink(),
              ),
            ],
          ),
        );
      },
    );
  }
}
