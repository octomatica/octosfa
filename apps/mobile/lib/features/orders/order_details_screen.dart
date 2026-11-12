import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:sfa_config/sfa_config.dart' show DeliveryDateIssue;

import '../../data/db/database.dart';
import '../../data/orders.dart' show orderCommentMaxLength;
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import '../../ui/widgets/choice_chips.dart';
import '../../ui/widgets/date_fields.dart' show isoDay;
import '../../ui/widgets/keyboard_scope.dart';
import '../../ui/widgets/status_message.dart';
import '../../ui/widgets/test_id.dart';
import 'order_details_bloc.dart';

/// «Details» of an order draft (RFC-4 «Заказы» «Реквизиты», spec §7): three cards — the contract
/// and its counterparty; delivery date, warehouse, price type, way of delivery and address;
/// discount, promotion and comment. A field the project does not let change is read-only with a
/// lock and «from contract»; fields of settings that are off are not shown. «To products» at the
/// bottom opens the catalog of complete details ([onToProducts], task O.13).
class OrderDetailsScreen extends StatelessWidget {
  const OrderDetailsScreen({super.key, this.onToProducts});

  /// Opens the catalog of the draft; null — not in this build: the button stays off once the
  /// details are complete.
  final VoidCallback? onToProducts;

  void _say(BuildContext context, String text, Key key) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(key: key, content: Text(text)));
  }

  @override
  Widget build(BuildContext context) => MultiBlocListener(
    listeners: [
      BlocListener<OrderDetailsBloc, OrderDetailsState>(
        listenWhen: (a, b) => b.contractGone > a.contractGone,
        listener: (context, _) => _say(
          context,
          context.l10n.orderContractGone,
          const Key('order.contract_gone'),
        ),
      ),
      BlocListener<OrderDetailsBloc, OrderDetailsState>(
        listenWhen: (a, b) => b.saveFailed > a.saveFailed,
        listener: (context, _) => _say(
          context,
          context.l10n.orderSaveFailed,
          const Key('order.save_failed'),
        ),
      ),
      BlocListener<OrderDetailsBloc, OrderDetailsState>(
        listenWhen: (a, b) => b.notFilled > a.notFilled,
        listener: (context, _) => _say(
          context,
          context.l10n.orderDetailsIncomplete,
          const Key('order.details_incomplete'),
        ),
      ),
      BlocListener<OrderDetailsBloc, OrderDetailsState>(
        listenWhen: (a, b) => b.toProducts > a.toProducts,
        listener: (context, _) => onToProducts?.call(),
      ),
    ],
    child: BlocBuilder<OrderDetailsBloc, OrderDetailsState>(
      builder: (context, state) {
        final l10n = context.l10n;
        final complete = state.complete;
        return KeyboardScope(
          child: Scaffold(
            appBar: AppBar(title: Text(l10n.orderDetailsTitle)),
            body: switch (state.stage) {
              DetailsStage.loading => const Center(
                child: CircularProgressIndicator(),
              ),
              DetailsStage.catalogUnavailable => _Unavailable(
                key: const Key('order.catalog_unavailable'),
                text: l10n.orderCatalogUnavailable,
              ),
              // Without the outlet data only the contract, the date and the promotion wait
              // (spec R-STORE-1): the rest of the form stays.
              DetailsStage.outletUnavailable ||
              DetailsStage.ready => _Form(state: state),
            },
            bottomNavigationBar:
                state.stage == DetailsStage.ready ||
                    state.stage == DetailsStage.outletUnavailable
                ? BottomActionBar(
                    child: TestId(
                      'order.to_products',
                      child: FilledButton(
                        key: const Key('order.to_products'),
                        // Not complete: the tap says why (spec §6.3).
                        onPressed: complete && onToProducts == null
                            ? null
                            : () => context.read<OrderDetailsBloc>().add(
                                const ToProductsTapped(),
                              ),
                        child: Text(l10n.orderToProducts),
                      ),
                    ),
                  )
                : null,
          ),
        );
      },
    ),
  );
}

class _Unavailable extends StatelessWidget {
  const _Unavailable({super.key, required this.text});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(SfaSpacing.l),
    child: StatusMessage(status: SfaStatus.warning, text: text),
  );
}

class _Form extends StatefulWidget {
  const _Form({required this.state});

  final OrderDetailsState state;

  @override
  State<_Form> createState() => _FormState();
}

class _FormState extends State<_Form> {
  // Typed text stays as typed: the stored value is trimmed or canonical (README «Поля ввода»).
  late final _discount = TextEditingController(
    text: widget.state.draft?.discount ?? '',
  );
  late final _comment = TextEditingController(
    text: widget.state.draft?.comment ?? '',
  );

  @override
  void dispose() {
    _discount.dispose();
    _comment.dispose();
    super.dispose();
  }

  OrderDetailsBloc get _bloc => context.read<OrderDetailsBloc>();

  @override
  Widget build(BuildContext context) {
    final state = widget.state;
    final draft = state.draft;
    final settings = state.settings;
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final outlet = state.outlet;
    final editable = state.editable && draft != null;
    final free = state.freeEditable && draft != null;
    final contract = state.contract;
    final active = state.data.activeContracts;
    return ListView(
      key: const Key('order.details'),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.all(SfaSpacing.l),
      children: [
        if (state.stage == DetailsStage.outletUnavailable)
          Padding(
            padding: const EdgeInsets.only(bottom: SfaSpacing.m),
            child: StatusMessage(
              key: const Key('order.outlet_unavailable'),
              status: SfaStatus.warning,
              text: l10n.orderOutletUnavailable,
            ),
          ),
        if (state.noContracts)
          Padding(
            padding: const EdgeInsets.only(bottom: SfaSpacing.m),
            child: StatusMessage(
              key: const Key('order.no_contracts'),
              status: SfaStatus.error,
              text: l10n.orderNoContracts,
            ),
          ),
        _Section(
          children: [
            if (outlet != null) ...[
              Text(outlet.name, style: text.titleMedium),
              if (outlet.publicName case final name?) Text(name),
            ],
            const SizedBox(height: SfaSpacing.s),
            _PickField(
              key: const Key('order.contract'),
              label: l10n.orderContract,
              value: contract?.name,
              onTap: editable && active.isNotEmpty
                  ? () async {
                      final id = await _pick(context, l10n.orderContract, [
                        for (final c in active) (key: c.id, label: c.name),
                      ], contract?.id);
                      if (id != null) _bloc.add(ContractPicked(id));
                    }
                  : null,
            ),
            _ReadOnly(
              label: l10n.orderCounterparty,
              value: contract?.counterpartyName,
            ),
          ],
        ),
        _Section(
          children: [
            _DeliveryDate(state: state, enabled: editable),
            _PickField(
              key: const Key('order.warehouse'),
              label: l10n.orderWarehouse,
              value: state.warehouse?.name,
              locked: !settings.allowWarehouseEdit,
              onTap: free && settings.allowWarehouseEdit
                  ? () async {
                      final id = await _pick(context, l10n.orderWarehouse, [
                        for (final w in state.catalog.warehouses)
                          (key: w.id, label: w.name),
                      ], draft.warehouseId);
                      if (id != null) _bloc.add(WarehousePicked(id));
                    }
                  : null,
            ),
            _PickField(
              key: const Key('order.price_list'),
              label: l10n.orderPriceList,
              value: state.priceList?.name,
              locked: !settings.allowPriceListEdit,
              onTap: free && settings.allowPriceListEdit
                  ? () async {
                      final id = await _pick(context, l10n.orderPriceList, [
                        for (final p in state.catalog.priceLists)
                          (key: p.id, label: p.name),
                      ], draft.priceListId);
                      if (id != null) _bloc.add(PriceListPicked(id));
                    }
                  : null,
            ),
            if (settings.deliveryTypeEnabled) ...[
              const SizedBox(height: SfaSpacing.s),
              Text(l10n.orderDeliveryMethod, style: text.labelLarge),
              const SizedBox(height: SfaSpacing.xs),
              SegmentedButton<DeliveryMethod>(
                key: const Key('order.delivery_method'),
                segments: [
                  ButtonSegment(
                    value: DeliveryMethod.shipment,
                    label: Text(l10n.orderShipment),
                  ),
                  ButtonSegment(
                    value: DeliveryMethod.pickup,
                    label: Text(l10n.orderPickup),
                  ),
                ],
                emptySelectionAllowed: true,
                selected: {?DeliveryMethod.of(draft?.deliveryMethod)},
                onSelectionChanged: free
                    ? (picked) {
                        if (picked.isNotEmpty) {
                          _bloc.add(DeliveryMethodPicked(picked.single));
                        }
                      }
                    : null,
              ),
            ],
            _ReadOnly(label: l10n.orderAddress, value: outlet?.address),
          ],
        ),
        _Section(
          children: [
            if (settings.discountEdit)
              TextField(
                key: const Key('order.discount'),
                controller: _discount,
                enabled: free,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                onTapOutside: dismissKeyboardOnTapOutside,
                decoration: InputDecoration(
                  labelText: l10n.orderDiscount,
                  errorText: state.discountInvalid
                      ? l10n.orderDiscountInvalid
                      : null,
                ),
                onChanged: (v) => _bloc.add(DiscountTyped(v)),
              ),
            const SizedBox(height: SfaSpacing.s),
            if (settings.promoEnabled) ...[
              Text(l10n.orderPromo, style: text.labelLarge),
              const SizedBox(height: SfaSpacing.xs),
              if (state.promos.isEmpty)
                Text(l10n.orderNoPromo, key: const Key('order.no_promo'))
              else
                IgnorePointer(
                  ignoring: !editable,
                  child: ChoiceChips(
                    key: const Key('order.promo'),
                    options: [
                      for (final p in state.promos) (key: p.id, label: p.name),
                    ],
                    selected: [
                      for (final p in state.promos)
                        if (p.id == draft?.promoId) p.id,
                    ],
                    onChanged: (picked) =>
                        _bloc.add(PromoPicked(picked.firstOrNull)),
                  ),
                ),
            ] else
              SwitchListTile.adaptive(
                key: const Key('order.promo_participation'),
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.orderPromoParticipation),
                value: draft?.promoParticipation ?? false,
                onChanged: editable
                    ? (v) => _bloc.add(PromoParticipationSet(v))
                    : null,
              ),
            TextField(
              key: const Key('order.comment'),
              controller: _comment,
              enabled: free,
              minLines: 1,
              maxLines: 5,
              maxLength: orderCommentMaxLength,
              onTapOutside: dismissKeyboardOnTapOutside,
              decoration: InputDecoration(labelText: l10n.orderComment),
              onChanged: (v) => _bloc.add(CommentTyped(v)),
            ),
          ],
        ),
      ],
    );
  }
}

/// One of the three cards of the screen.
class _Section extends StatelessWidget {
  const _Section({required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Card(
    margin: const EdgeInsets.only(bottom: SfaSpacing.m),
    child: Padding(
      padding: const EdgeInsets.all(SfaSpacing.l),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      ),
    ),
  );
}

class _ReadOnly extends StatelessWidget {
  const _ReadOnly({required this.label, required this.value});

  final String label;
  final String? value;

  @override
  Widget build(BuildContext context) => ListTile(
    contentPadding: EdgeInsets.zero,
    title: Text(label),
    subtitle: Text(value ?? '—'),
  );
}

/// A field that opens a list to choose from; [locked] — set by the contract, read-only with a
/// lock and «from contract».
class _PickField extends StatelessWidget {
  const _PickField({
    super.key,
    required this.label,
    required this.value,
    required this.onTap,
    this.locked = false,
  });

  final String label;
  final String? value;
  final VoidCallback? onTap;
  final bool locked;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      minTileHeight: SfaSize.minTouchTarget,
      title: Text(label),
      subtitle: Text(
        locked
            ? '${value ?? l10n.orderNotChosen} · ${l10n.orderFromContract}'
            : value ?? l10n.orderNotChosen,
      ),
      trailing: Icon(
        locked ? Icons.lock_outline : Icons.chevron_right,
        size: SfaSize.icon,
      ),
      enabled: onTap != null || locked,
      onTap: onTap,
    );
  }
}

/// A list in a bottom sheet; pops with the key picked.
Future<String?> _pick(
  BuildContext context,
  String title,
  List<ChoiceOption> options,
  String? selected,
) => showModalBottomSheet<String>(
  context: context,
  showDragHandle: true,
  isScrollControlled: true,
  builder: (context) => SafeArea(
    child: ListView(
      shrinkWrap: true,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.l),
          child: Text(title, style: Theme.of(context).textTheme.titleMedium),
        ),
        for (final o in options)
          ListTile(
            key: Key('order.pick.${o.key}'),
            title: Text(o.label),
            trailing: o.key == selected
                ? const Icon(Icons.check, size: SfaSize.icon)
                : null,
            onTap: () => Navigator.of(context).pop(o.key),
          ),
      ],
    ),
  ),
);

DateTime _day(String iso) => DateTime.parse(iso);

/// The delivery date (spec §7.4): from tomorrow of the project to + 365 days, closed days of the
/// outlet not selectable; a stored date now in the past is highlighted (§6.3). The Material picker
/// on both platforms: the Cupertino wheel cannot leave out single days.
class _DeliveryDate extends StatelessWidget {
  const _DeliveryDate({required this.state, required this.enabled});

  final OrderDetailsState state;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final date = state.draft?.deliveryDate;
    final shown = date == null
        ? l10n.orderNotChosen
        : MaterialLocalizations.of(context).formatMediumDate(_day(date));
    final issue = state.dateIssue;
    final error = issue != null;
    final colors = SfaColors.of(context);
    return ListTile(
      key: const Key('order.delivery_date'),
      contentPadding: EdgeInsets.zero,
      minTileHeight: SfaSize.minTouchTarget,
      title: Text(l10n.orderDeliveryDate),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(shown),
          if (issue == DeliveryDateIssue.closed)
            Text(
              l10n.orderDateClosed,
              key: const Key('order.date_closed'),
              style: TextStyle(color: colors.error),
            )
          else if (error)
            Text(
              l10n.orderDateNotFuture,
              key: const Key('order.date_not_future'),
              style: TextStyle(color: colors.error),
            ),
        ],
      ),
      trailing: Icon(
        error ? SfaStatus.error.icon : Icons.calendar_today_outlined,
        color: error ? colors.error : null,
        size: SfaSize.icon,
      ),
      enabled: enabled,
      onTap: enabled ? () => _open(context) : null,
    );
  }

  Future<void> _open(BuildContext context) async {
    final bloc = context.read<OrderDetailsBloc>();
    final window = state.window;
    final first = _day(window.earliest);
    final last = _day(window.latest);
    final closed = state.data.closedDays.toSet();
    bool selectable(DateTime d) => !closed.contains(isoDay(d));
    // The picker opens on the stored date, or on the earliest one when it is earlier (§7.4).
    var initial = state.draft?.deliveryDate == null
        ? first
        : _day(state.draft!.deliveryDate!);
    if (initial.isBefore(first)) initial = first;
    if (initial.isAfter(last)) initial = last;
    while (!selectable(initial) && initial.isBefore(last)) {
      initial = DateTime(initial.year, initial.month, initial.day + 1);
    }
    if (!selectable(initial)) return;
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: first,
      lastDate: last,
      selectableDayPredicate: selectable,
    );
    if (picked != null) bloc.add(DeliveryDatePicked(isoDay(picked)));
  }
}
