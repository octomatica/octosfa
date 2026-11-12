import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../data/orders.dart';
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/keyboard_scope.dart';
import '../../ui/widgets/status_message.dart';
import '../../ui/widgets/test_id.dart';
import 'group_tree.dart';
import 'order_catalog_bloc.dart';
import 'order_format.dart';
import 'order_quantity_sheet.dart';

/// The catalog of a draft (RFC-4 «Заказы» «Каталог», spec §9): the outlet, the warehouse and the
/// price type on top; search, «Groups · N», «Hide out of stock», «Reset»; products with a check
/// box, price or «no price», code and stock; the totals of the whole order and «Set quantity · N»
/// at the bottom.
class OrderCatalogScreen extends StatefulWidget {
  const OrderCatalogScreen({super.key});

  @override
  State<OrderCatalogScreen> createState() => _OrderCatalogScreenState();
}

class _OrderCatalogScreenState extends State<OrderCatalogScreen> {
  final _search = TextEditingController();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _say(BuildContext context, String text, Key key) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(key: key, content: Text(text)));
  }

  @override
  Widget build(BuildContext context) => MultiBlocListener(
    listeners: [
      BlocListener<OrderCatalogBloc, OrderCatalogState>(
        listenWhen: (a, b) => b.outOfStock > a.outOfStock,
        listener: (context, _) => _say(
          context,
          context.l10n.orderProductOutOfStock,
          const Key('order.out_of_stock'),
        ),
      ),
      BlocListener<OrderCatalogBloc, OrderCatalogState>(
        listenWhen: (a, b) => b.saveFailed > a.saveFailed,
        listener: (context, _) => _say(
          context,
          context.l10n.orderSaveFailed,
          const Key('order.save_failed'),
        ),
      ),
    ],
    child: BlocBuilder<OrderCatalogBloc, OrderCatalogState>(
      builder: (context, state) {
        final l10n = context.l10n;
        final snapshot = state.snapshot;
        final subtitle = [
          ?snapshot.outlet?.name,
          ?snapshot.warehouse?.name,
          ?snapshot.priceList(snapshot.draft?.priceListId)?.name,
        ].join(' · ');
        return KeyboardScope(
          child: Scaffold(
            appBar: AppBar(
              // «Back to draft» of the mock-up: the catalog always opens over its draft.
              leading: IconButton(
                key: const Key('order.catalog.back'),
                tooltip: l10n.orderBackToDraft,
                icon: const BackButtonIcon(),
                onPressed: () => Navigator.of(context).maybePop(),
              ),
              title: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(l10n.orderCatalogTitle),
                  if (subtitle.isNotEmpty)
                    Text(
                      subtitle,
                      key: const Key('order.catalog.subtitle'),
                      style: Theme.of(context).textTheme.bodySmall,
                      overflow: TextOverflow.ellipsis,
                    ),
                ],
              ),
            ),
            body: switch (state.stage) {
              CatalogStage.loading => const Center(
                child: CircularProgressIndicator(),
              ),
              CatalogStage.unavailable => Padding(
                padding: const EdgeInsets.all(SfaSpacing.l),
                child: StatusMessage(
                  key: const Key('order.catalog_unavailable'),
                  status: SfaStatus.warning,
                  text: l10n.orderCatalogUnavailable,
                ),
              ),
              CatalogStage.ready => _List(state: state, search: _search),
            },
            bottomNavigationBar: state.stage == CatalogStage.ready
                ? _Totals(state: state)
                : null,
          ),
        );
      },
    ),
  );
}

class _List extends StatelessWidget {
  const _List({required this.state, required this.search});

  final OrderCatalogState state;
  final TextEditingController search;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final bloc = context.read<OrderCatalogBloc>();
    final visible = state.visible;
    final chosen = state.tree.chosen(state.groups);
    return CustomScrollView(
      key: const Key('order.catalog'),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      slivers: [
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(
            SfaSpacing.l,
            SfaSpacing.s,
            SfaSpacing.l,
            0,
          ),
          sliver: SliverList.list(
            children: [
              TextField(
                key: const Key('order.search'),
                controller: search,
                onTapOutside: dismissKeyboardOnTapOutside,
                decoration: InputDecoration(
                  prefixIcon: const Icon(SfaIcons.search),
                  hintText: l10n.orderSearch,
                ),
                onChanged: (v) => bloc.add(SearchTyped(v)),
              ),
              const SizedBox(height: SfaSpacing.s),
              Wrap(
                spacing: SfaSpacing.s,
                runSpacing: SfaSpacing.s,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  FilterChip(
                    key: const Key('order.groups'),
                    avatar: const Icon(
                      SfaIcons.filter,
                      size: SfaSize.iconSmall,
                    ),
                    label: Text(
                      chosen == 0
                          ? l10n.orderGroups
                          : l10n.orderGroupsCount(chosen),
                    ),
                    selected: chosen > 0,
                    showCheckmark: false,
                    onSelected: state.tree.entries.isEmpty
                        ? null
                        : (_) => unawaited(_openGroups(context, state)),
                  ),
                  FilterChip(
                    key: const Key('order.hide_out_of_stock'),
                    label: Text(l10n.orderHideOutOfStock),
                    selected: state.hideOutOfStock,
                    onSelected: (_) => bloc.add(const HideOutOfStockToggled()),
                  ),
                  TextButton(
                    key: const Key('order.reset_filters'),
                    onPressed: state.filtersActive
                        ? () => bloc.add(const FiltersReset())
                        : null,
                    child: Text(l10n.orderResetFilters),
                  ),
                ],
              ),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      l10n.orderProducts(visible.length),
                      key: const Key('order.found'),
                      style: Theme.of(context).textTheme.labelLarge,
                    ),
                  ),
                  TextButton(
                    key: const Key('order.select_all'),
                    onPressed: visible.any((i) => i.stock > 0)
                        ? () => bloc.add(const SelectAllTapped())
                        : null,
                    child: Text(l10n.orderSelectAll),
                  ),
                ],
              ),
            ],
          ),
        ),
        if (visible.isEmpty)
          SliverPadding(
            padding: const EdgeInsets.all(SfaSpacing.l),
            sliver: SliverToBoxAdapter(
              child: Text(
                l10n.orderNoItems,
                key: const Key('order.no_items'),
                textAlign: TextAlign.center,
              ),
            ),
          )
        else
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(
              SfaSpacing.l,
              0,
              SfaSpacing.l,
              SfaSpacing.l,
            ),
            sliver: SliverList.builder(
              itemCount: visible.length,
              itemBuilder: (context, i) =>
                  _ProductRow(item: visible[i], state: state),
            ),
          ),
      ],
    );
  }

  Future<void> _openGroups(
    BuildContext context,
    OrderCatalogState state,
  ) async {
    final bloc = context.read<OrderCatalogBloc>();
    final picked = await showModalBottomSheet<Set<String>>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => GroupsSheet(state: state),
    );
    if (picked != null) bloc.add(GroupsApplied(picked));
  }
}

/// A product of the catalog (spec §9.2): unit price without discount by the price type of its line
/// or the resolved one, «no price» without one; stock in words; in the order — quantity, sum and
/// the line discount.
class _ProductRow extends StatelessWidget {
  const _ProductRow({required this.item, required this.state});

  final CatalogItem item;
  final OrderCatalogState state;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final colors = SfaColors.of(context);
    final snapshot = state.snapshot;
    final selected = state.selected.contains(item.id);
    final line = snapshot.line(item.id);
    final list = snapshot.pick(item).resolved;
    final price = list == null ? null : item.prices[list];
    final currency = snapshot.view?.currency ?? '';
    final out = item.stock <= 0;
    final name = item.product.name;
    final sum = line?.totals?.sum;
    final discount = line?.line.discount;
    return Opacity(
      opacity: out ? 0.62 : 1,
      child: Card(
        key: Key('order.product.${item.id}'),
        margin: const EdgeInsets.only(bottom: SfaSpacing.s),
        child: InkWell(
          borderRadius: BorderRadius.circular(SfaRadius.card),
          onTap: () =>
              context.read<OrderCatalogBloc>().add(ProductTapped(item.id)),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(
              0,
              SfaSpacing.s,
              SfaSpacing.l,
              SfaSpacing.s,
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox.square(
                  dimension: SfaSize.minTouchTarget,
                  child: Checkbox(
                    key: Key('order.pick.${item.id}'),
                    value: selected,
                    semanticLabel: selected
                        ? l10n.orderUnselect(name)
                        : l10n.orderSelect(name),
                    onChanged: (_) => context.read<OrderCatalogBloc>().add(
                      ProductTapped(item.id),
                    ),
                  ),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(child: Text(name, style: text.titleSmall)),
                          const SizedBox(width: SfaSpacing.s),
                          Text(
                            price == null
                                ? l10n.orderNoPrice
                                : formatOrderMoney(context, price, currency),
                            key: Key('order.price.${item.id}'),
                            style: text.titleSmall?.copyWith(
                              color: price == null ? colors.warning : null,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: SfaSpacing.xs),
                      Wrap(
                        spacing: SfaSpacing.s,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            item.product.externalCode,
                            style: text.bodySmall?.copyWith(
                              color: colors.textSecondary,
                            ),
                          ),
                          _StockLabel(stock: item.stock),
                        ],
                      ),
                      if (line != null)
                        Padding(
                          padding: const EdgeInsets.only(top: SfaSpacing.xs),
                          child: Text(
                            [
                              l10n.orderInOrder(
                                line.line.quantity,
                                sum == null
                                    ? l10n.orderUnavailable
                                    : formatOrderMoney(context, sum, currency),
                              ),
                              if (snapshot.settings.discountEdit &&
                                  discount != null)
                                formatOrderDiscount(context, discount),
                            ].join(' · '),
                            key: Key('order.in_order.${item.id}'),
                            style: text.bodySmall?.copyWith(
                              color: colors.accent,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                    ],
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

class _StockLabel extends StatelessWidget {
  const _StockLabel({required this.stock});

  final int stock;

  @override
  Widget build(BuildContext context) {
    final colors = SfaColors.of(context);
    final out = stock <= 0;
    final color = out ? colors.textSecondary : colors.success;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(
          out ? SfaIcons.outOfStock : SfaStatus.success.icon,
          size: SfaSize.iconSmall,
          color: color,
        ),
        const SizedBox(width: SfaSpacing.xs),
        Text(
          out ? context.l10n.orderGroupOut : context.l10n.orderInStock(stock),
          style: Theme.of(context).textTheme.labelMedium
              ?.copyWith(color: color),
        ),
      ],
    );
  }
}

/// The totals of the whole order while picking (spec §9.1) and «Set quantity · N».
class _Totals extends StatelessWidget {
  const _Totals({required this.state});

  final OrderCatalogState state;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final colors = SfaColors.of(context);
    final view = state.snapshot.view;
    final totals = view?.totals;
    final picked = state.selected.length;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: const BorderRadius.vertical(
          top: Radius.circular(SfaRadius.sheet),
        ),
        boxShadow: [
          BoxShadow(
            color: colors.shadow,
            blurRadius: SfaSpacing.l,
            offset: const Offset(0, -SfaSpacing.xs),
          ),
        ],
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.all(SfaSpacing.l),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      l10n.orderCatalogTotals(
                        totals?.lineCount ?? 0,
                        totals?.totalQuantity ?? 0,
                      ),
                      key: const Key('order.catalog.totals'),
                      style: text.bodyMedium,
                    ),
                  ),
                  if (totals != null && view?.currency != null)
                    Text(
                      formatOrderMoney(
                        context,
                        totals.totalSum,
                        view!.currency!,
                      ),
                      key: const Key('order.catalog.total'),
                      style: text.titleMedium,
                    ),
                ],
              ),
              const SizedBox(height: SfaSpacing.s),
              SizedBox(
                height: SfaSize.button,
                child: TestId(
                  'order.set_quantity',
                  child: FilledButton(
                    key: const Key('order.set_quantity'),
                    onPressed: picked == 0 || state.snapshot.draft == null
                        ? null
                        : () {
                            final bloc = context.read<OrderCatalogBloc>();
                            openQuantity(
                              context,
                              state.snapshot.form(state.picked),
                              (changes) => bloc.add(CatalogLinesSaved(changes)),
                            );
                          },
                    child: Text(l10n.orderSetQuantity(picked)),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The tree of product groups (RFC-4 «Каталог»: a tick — the whole group, a dash — part of it;
/// «Reset», «Show · N products»). Pops with the groups to apply.
class GroupsSheet extends StatefulWidget {
  const GroupsSheet({super.key, required this.state});

  final OrderCatalogState state;

  @override
  State<GroupsSheet> createState() => _GroupsSheetState();
}

class _GroupsSheetState extends State<GroupsSheet> {
  late Set<String> _checked = widget.state.groups;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final text = Theme.of(context).textTheme;
    final tree = widget.state.tree;
    final items = widget.state.items;
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.8,
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.l),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(l10n.orderGroupsTitle, style: text.titleLarge),
                  ),
                  Text(l10n.orderGroupsLegend, style: text.bodySmall),
                ],
              ),
              Flexible(
                child: ListView(
                  key: const Key('order.groups.tree'),
                  shrinkWrap: true,
                  children: [
                    for (final e in tree.entries)
                      _GroupRow(
                        entry: e,
                        check: tree.check(_checked, e.group.id),
                        count: tree.count(e.group.id, items),
                        onTap: () => setState(
                          () => _checked = tree.toggle(_checked, e.group.id),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: SfaSpacing.s),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      key: const Key('order.groups.reset'),
                      onPressed: () => setState(() => _checked = {}),
                      child: Text(l10n.orderResetFilters),
                    ),
                  ),
                  const SizedBox(width: SfaSpacing.s),
                  Expanded(
                    flex: 2,
                    child: FilledButton(
                      key: const Key('order.groups.show'),
                      onPressed: () => Navigator.of(context).pop(_checked),
                      child: Text(
                        l10n.orderGroupsShow(widget.state.countWith(_checked)),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: SfaSpacing.l),
            ],
          ),
        ),
      ),
    );
  }
}

class _GroupRow extends StatelessWidget {
  const _GroupRow({
    required this.entry,
    required this.check,
    required this.count,
    required this.onTap,
  });

  final GroupEntry entry;
  final GroupCheck check;
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final id = entry.group.id;
    return InkWell(
      key: Key('order.group.$id'),
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: SfaSize.minTouchTarget),
        child: Padding(
          padding: EdgeInsetsDirectional.only(
            start: SfaSpacing.xl * entry.depth,
          ),
          child: Row(
            children: [
              Checkbox(
                key: Key('order.group.$id.${check.name}'),
                tristate: true,
                value: switch (check) {
                  GroupCheck.full => true,
                  GroupCheck.partial => null,
                  GroupCheck.none => false,
                },
                onChanged: (_) => onTap(),
              ),
              Expanded(
                child: Text(
                  entry.group.name,
                  style: entry.depth == 0 ? text.titleSmall : text.bodyLarge,
                ),
              ),
              Text('$count', style: text.bodySmall),
            ],
          ),
        ),
      ),
    );
  }
}
