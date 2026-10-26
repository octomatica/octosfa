import 'package:equatable/equatable.dart';
import 'package:flutter/cupertino.dart' show CupertinoDialogAction;
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../../app/field_work.dart';
import '../../data/db/database.dart';
import '../../data/field_data.dart' show lastPriceKey;
import '../../data/visits.dart' show SnapshotItem;
import '../../l10n/language.dart';
import '../../ui/tokens/tokens.dart';
import '../../ui/widgets/bottom_action_bar.dart';
import '../../ui/widgets/date_fields.dart' show isoDay;
import '../../ui/widgets/keyboard_scope.dart';
import '../../ui/widgets/number_field.dart' show decimalSeparator;
import 'answer_errors.dart';
import 'answer_field.dart';
import 'block_screen.dart';
import 'product_rows.dart';
import 'visit_bloc.dart';

/// A per_product block (RFC-4 «Блок по SKU»): a dense lazy list of SKU rows grouped by category
/// under sticky headers, the first question answered in the row, the others opening under it by
/// conditions. Search, status chips, brand and category on top; «Filled X of Y» in the header;
/// «Mark the rest: on the shelf» with the project flag.
///
/// Each row follows only its own SKU in the [VisitBloc] state, so an answer rebuilds its row and
/// the counter, not the list (RFC-4 «Производительность», S2-UI1). The rows a filter shows are
/// picked when it changes: a row answered under «Not filled» stays until the next change.
class ProductBlockScreen extends StatefulWidget {
  const ProductBlockScreen({
    super.key,
    required this.work,
    required this.index,
    this.gapsOnly = false,
  });

  final FieldWork work;
  final int index;

  /// Opens on the rows with gaps (from the gaps of a finish check).
  final bool gapsOnly;

  @override
  State<ProductBlockScreen> createState() => _ProductBlockScreenState();
}

class _ProductBlockScreenState extends State<ProductBlockScreen> {
  final _scroll = ScrollController();
  final _search = TextEditingController();
  late RowFilters _filters = RowFilters(
    status: widget.gapsOnly ? RowFilter.gaps : RowFilter.all,
  );

  /// The rows the filters show, in snapshot order; null until the visit is loaded.
  List<SnapshotItem>? _rows;
  final _rowKeys = <String, GlobalKey>{};

  /// The SKU whose answer the worker just gave with a tap: once its row is filled in, the list
  /// moves on to the next empty one (RFC-4 «Навигация по списку»).
  String? _advanceFrom;

  @override
  void initState() {
    super.initState();
    _refilter(context.read<VisitBloc>().state);
  }

  @override
  void dispose() {
    _scroll.dispose();
    _search.dispose();
    super.dispose();
  }

  Block? _blockOf(VisitState state) => state.template?.blocks[widget.index];

  List<SnapshotItem>? _items(VisitState state) {
    final block = _blockOf(state);
    final content = state.content;
    if (block == null || content == null) return null;
    return content.snapshots[block.key] ?? const [];
  }

  void _refilter(VisitState state) {
    final items = _items(state);
    if (items == null) return;
    final block = _blockOf(state)!;
    final failed = productsWithErrors(state, block);
    _rows = filterRows(
      items,
      _filters,
      (p) => rowStatus(state, block, p, failed),
      (p) => rowStarted(state, block, p),
    );
  }

  void _setFilters(RowFilters filters) {
    setState(() {
      _filters = filters;
      _refilter(context.read<VisitBloc>().state);
    });
    if (_scroll.hasClients) _scroll.jumpTo(0);
  }

  void _onAnswered(String product, Question question) {
    // Typed values save on every key: a typed answer moves the list on when the worker leaves
    // the field (keyboard «Done» or a tap elsewhere), a tap answer at once.
    _advanceFrom = question is BooleanQuestion || question is SelectQuestion
        ? product
        : null;
  }

  void _onFieldLeft(String product) {
    _advanceFrom = product;
    _onState(context.read<VisitBloc>().state);
  }

  /// After the answer that fills its row in, the next row of the list not started yet.
  void _onState(VisitState state) {
    final from = _advanceFrom;
    final rows = _rows;
    final block = _blockOf(state);
    if (from == null || rows == null || block == null) return;
    // Started, and the validator finds nothing in it: every required question it shows has its
    // answer.
    if (rowStatus(state, block, from) != RowStatus.done) return;
    _advanceFrom = null;
    final at = rows.indexWhere((r) => r.id == from);
    final next = rows
        .skip(at + 1)
        .where((r) => !rowStarted(state, block, r.id))
        .firstOrNull;
    if (next != null) _reveal(next.id);
  }

  /// Scrolls [product]'s row into view. A row the lazy list has not built yet is reached by
  /// screens towards it.
  Future<void> _reveal(String product) async {
    for (var i = 0; i < 50; i++) {
      if (!mounted) return;
      final row = _rowKeys[product]?.currentContext;
      if (row != null && row.mounted) {
        if (_inView(row)) return;
        await Scrollable.ensureVisible(
          row,
          alignment: 0.15,
          duration: const Duration(milliseconds: 250),
        );
        return;
      }
      if (!_scroll.hasClients) return;
      final position = _scroll.position;
      if (position.pixels >= position.maxScrollExtent) return;
      _scroll.jumpTo(
        (position.pixels + position.viewportDimension * 0.8).clamp(
          0,
          position.maxScrollExtent,
        ),
      );
      await WidgetsBinding.instance.endOfFrame;
    }
  }

  /// The whole row is on screen, below the pinned category header: nothing to scroll.
  bool _inView(BuildContext row) {
    final box = row.findRenderObject();
    final view = Scrollable.maybeOf(row)?.context.findRenderObject();
    if (box is! RenderBox || view is! RenderBox) return false;
    final top = box.localToGlobal(Offset.zero).dy;
    final viewTop = view.localToGlobal(Offset.zero).dy + SfaSize.minTouchTarget;
    return top >= viewTop &&
        top + box.size.height <=
            viewTop - SfaSize.minTouchTarget + view.size.height;
  }

  @override
  Widget build(BuildContext context) => BlocConsumer<VisitBloc, VisitState>(
    listenWhen: (a, b) =>
        b.stage == VisitStage.finished ||
        !identical(a.content, b.content) ||
        (b.restMark != null && a.restMark != b.restMark),
    listener: (context, state) {
      if (state.stage == VisitStage.finished) {
        Navigator.of(context).pop();
        return;
      }
      if (_rows == null) setState(() => _refilter(state));
      _onState(state);
      final mark = state.restMark;
      if (mark != null && mark.at != _shownMark) {
        _shownMark = mark.at;
        _showUndo(context, mark);
      }
    },
    // The list itself changes only with what it is made of; rows and the counter follow their
    // own part of the state.
    buildWhen: (a, b) =>
        a.template != b.template ||
        a.currency != b.currency ||
        a.markRest != b.markRest ||
        a.isEditable != b.isEditable ||
        a.context.date != b.context.date ||
        _blockShown(a) != _blockShown(b) ||
        _next(a) != _next(b) ||
        !_sameItems(_items(a), _items(b)),
    builder: (context, state) {
      final block = _blockOf(state);
      final items = _items(state);
      final rows = _rows;
      if (block == null || items == null || rows == null) {
        return const Scaffold();
      }
      final shown = _blockShown(state);
      final date = state.context.date ?? isoDay(widget.work.clock());
      final markQuestion = state.markRest ? markRestQuestion(block) : null;
      return KeyboardScope(
        child: Scaffold(
          appBar: AppBar(
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(block.title),
                _Counter(block: block, total: items.length),
              ],
            ),
            bottom: shown && items.isNotEmpty
                ? _Filters(
                    items: items,
                    filters: _filters,
                    search: _search,
                    onChanged: _setFilters,
                  )
                : null,
          ),
          body: !shown
              ? BlockNotice(
                  key: const Key('block.hidden'),
                  text: context.l10n.blockNotApplicable,
                )
              : items.isEmpty
              ? BlockNotice(
                  key: const Key('block.empty'),
                  text: context.l10n.skuNoProducts,
                )
              : _list(context, block, rows, state.currency, date),
          bottomNavigationBar: BottomActionBar(
            child: Row(
              children: [
                if (shown && markQuestion != null && state.isEditable) ...[
                  Expanded(
                    child: OutlinedButton(
                      key: const Key('block.mark_rest'),
                      onPressed: () => _markRest(context, block, markQuestion),
                      child: Text(
                        context.l10n.skuMarkRest,
                        textAlign: TextAlign.center,
                      ),
                    ),
                  ),
                  const SizedBox(width: SfaSpacing.s),
                ],
                Expanded(
                  child: NextBlockButton(work: widget.work, next: _next(state)),
                ),
              ],
            ),
          ),
        ),
      );
    },
  );

  DateTime? _shownMark;

  /// The same SKU in the same order: every reload of the visit reads its snapshot anew.
  static bool _sameItems(List<SnapshotItem>? a, List<SnapshotItem>? b) {
    if (a == null || b == null || a.length != b.length) return a == b;
    for (var i = 0; i < a.length; i++) {
      if (a[i].id != b[i].id) return false;
    }
    return true;
  }

  bool _blockShown(VisitState state) {
    final block = _blockOf(state);
    return block != null && state.visibility[block.key] != false;
  }

  int? _next(VisitState state) {
    final template = state.template;
    return template == null
        ? null
        : nextVisibleBlock(template, state.visibility, widget.index);
  }

  Widget _list(
    BuildContext context,
    Block block,
    List<SnapshotItem> rows,
    String currency,
    String date,
  ) {
    if (rows.isEmpty) {
      return BlockNotice(
        key: const Key('rows.none'),
        text: context.l10n.skuNoMatch,
      );
    }
    // Groups by category in snapshot order: the snapshot is ordered by category (ADR-0033 p. 2).
    final groups = <(String?, List<SnapshotItem>)>[];
    for (final item in rows) {
      final category = categoryOf(item);
      if (groups.isEmpty || groups.last.$1 != category) {
        groups.add((category, []));
      }
      groups.last.$2.add(item);
    }
    return CustomScrollView(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      key: const Key('rows'),
      controller: _scroll,
      slivers: [
        for (final (category, items) in groups)
          SliverMainAxisGroup(
            slivers: [
              SliverPersistentHeader(
                pinned: true,
                delegate: _CategoryHeader(
                  category ?? context.l10n.skuOtherCategory,
                  items.length,
                ),
              ),
              SliverList.builder(
                itemCount: items.length,
                itemBuilder: (context, i) {
                  final item = items[i];
                  return _ProductRow(
                    key: _rowKeys.putIfAbsent(item.id, GlobalKey.new),
                    work: widget.work,
                    block: block,
                    item: item,
                    currency: currency,
                    visitDate: date,
                    onAnswered: _onAnswered,
                    onFieldLeft: _onFieldLeft,
                  );
                },
              ),
            ],
          ),
      ],
    );
  }

  /// «Mark the rest: on the shelf» over the empty rows of the current filter, after a
  /// confirmation; undone from the snack bar within [VisitBloc.undoWindow].
  Future<void> _markRest(
    BuildContext context,
    Block block,
    BooleanQuestion question,
  ) async {
    final bloc = context.read<VisitBloc>();
    final rows = _rows ?? const [];
    final products = restToMark(bloc.state, block, rows);
    final messenger = ScaffoldMessenger.of(context);
    final l10n = context.l10n;
    if (products.isEmpty) {
      messenger
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(l10n.skuAllAnswered)));
      return;
    }
    final count = l10n.countProducts(products.length);
    final ok = await showAdaptiveDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog.adaptive(
        title: Text(l10n.skuMarkTitle(count)),
        content: Text(
          l10n.skuMarkBody(question.label, VisitBloc.undoWindow.inSeconds),
        ),
        actions: [
          adaptiveAction(
            dialog,
            key: const Key('mark_rest.cancel'),
            label: l10n.cancel,
            onPressed: () => Navigator.of(dialog).pop(false),
          ),
          adaptiveAction(
            dialog,
            key: const Key('mark_rest.confirm'),
            label: l10n.skuMark,
            onPressed: () => Navigator.of(dialog).pop(true),
          ),
        ],
      ),
    );
    if (ok == true) bloc.add(RestMarked(question.key, products));
  }

  void _showUndo(BuildContext context, RestMark mark) {
    final bloc = context.read<VisitBloc>();
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          key: const Key('mark_rest.done'),
          content: Text(
            context.l10n.skuMarked(
              context.l10n.countProducts(mark.products.length),
            ),
          ),
          duration: VisitBloc.undoWindow,
          persist: false,
          action: SnackBarAction(
            key: const Key('mark_rest.undo'),
            label: context.l10n.undo,
            onPressed: () => bloc.add(const RestMarkUndone()),
          ),
        ),
      );
  }
}

/// A dialog action that looks native: a Cupertino action on iOS, a text button elsewhere.
Widget adaptiveAction(
  BuildContext context, {
  required Key key,
  required String label,
  required VoidCallback onPressed,
}) => switch (Theme.of(context).platform) {
  TargetPlatform.iOS || TargetPlatform.macOS => CupertinoDialogAction(
    key: key,
    onPressed: onPressed,
    child: Text(label),
  ),
  _ => TextButton(key: key, onPressed: onPressed, child: Text(label)),
};

/// «Filled X of Y» of a per_product block: SKU rows filled in without errors, of the snapshot.
class _Counter extends StatelessWidget {
  const _Counter({required this.block, required this.total});

  final Block block;
  final int total;

  @override
  Widget build(BuildContext context) =>
      BlocSelector<VisitBloc, VisitState, int>(
        selector: (state) {
          final items = state.content?.snapshots[block.key] ?? const [];
          final failed = productsWithErrors(state, block);
          return items
              .where(
                (i) => rowStatus(state, block, i.id, failed) == RowStatus.done,
              )
              .length;
        },
        builder: (context, done) => Text(
          context.l10n.skuFilled(done, total),
          key: const Key('block.counter'),
          style: Theme.of(context).textTheme.bodyMedium,
        ),
      );
}

/// Search, status chips, brand and category (RFC-4 «Навигация по списку»).
class _Filters extends StatelessWidget implements PreferredSizeWidget {
  const _Filters({
    required this.items,
    required this.filters,
    required this.search,
    required this.onChanged,
  });

  final List<SnapshotItem> items;
  final RowFilters filters;
  final TextEditingController search;
  final ValueChanged<RowFilters> onChanged;

  @override
  Size get preferredSize => const Size.fromHeight(
    SfaSize.button + SfaSize.minTouchTarget + SfaSpacing.s * 3,
  );

  @override
  Widget build(BuildContext context) {
    final brands = _values(items.map(brandOf));
    final categories = _values(items.map(categoryOf));
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        SfaSpacing.l,
        0,
        SfaSpacing.l,
        SfaSpacing.s,
      ),
      child: Column(
        children: [
          SizedBox(
            height: SfaSize.button,
            child: TextField(
              key: const Key('rows.search'),
              onTapOutside: dismissKeyboardOnTapOutside,
              controller: search,
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(
                isDense: true,
                prefixIcon: const Icon(Icons.search),
                hintText: context.l10n.skuSearch,
                border: const OutlineInputBorder(),
                suffixIcon: filters.query.isEmpty
                    ? null
                    : IconButton(
                        key: const Key('rows.search.clear'),
                        tooltip: context.l10n.clear,
                        icon: const Icon(Icons.close),
                        onPressed: () {
                          search.clear();
                          onChanged(filters.copyWith(query: ''));
                        },
                      ),
              ),
              onChanged: (q) => onChanged(filters.copyWith(query: q)),
            ),
          ),
          const SizedBox(height: SfaSpacing.s),
          SizedBox(
            height: SfaSize.minTouchTarget,
            // A few chips: built at once, so none is missing while it is off screen.
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final (status, label) in [
                    (RowFilter.all, context.l10n.skuFilterAll),
                    (RowFilter.unfilled, context.l10n.skuFilterUnfilled),
                    (RowFilter.gaps, context.l10n.skuFilterGaps),
                  ])
                    Padding(
                      padding: const EdgeInsets.only(right: SfaSpacing.s),
                      child: ChoiceChip(
                        key: Key('rows.filter.${status.name}'),
                        label: Text(label),
                        selected: filters.status == status,
                        onSelected: (_) =>
                            onChanged(filters.copyWith(status: status)),
                      ),
                    ),
                  if (brands.length > 1)
                    _ValueChip(
                      key: const Key('rows.brand'),
                      name: context.l10n.skuBrand,
                      value: filters.brand,
                      values: brands,
                      onChanged: (v) =>
                          onChanged(filters.copyWith(brand: () => v)),
                    ),
                  if (categories.length > 1)
                    _ValueChip(
                      key: const Key('rows.category'),
                      name: context.l10n.skuCategory,
                      value: filters.category,
                      values: categories,
                      onChanged: (v) =>
                          onChanged(filters.copyWith(category: () => v)),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  static List<String> _values(Iterable<String?> values) =>
      ({for (final v in values) ?v}.toList()..sort());
}

/// A brand or category chip: picks one value in a bottom sheet, «Any» clears it.
class _ValueChip extends StatelessWidget {
  const _ValueChip({
    super.key,
    required this.name,
    required this.value,
    required this.values,
    required this.onChanged,
  });

  final String name;
  final String? value;
  final List<String> values;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(right: SfaSpacing.s),
    child: FilterChip(
      label: Text(
        value == null ? name : context.l10n.skuChipValue(name, value!),
      ),
      selected: value != null,
      onSelected: (_) async {
        final picked = await showModalBottomSheet<(String?,)>(
          context: context,
          showDragHandle: true,
          builder: (sheet) => SafeArea(
            child: ListView(
              shrinkWrap: true,
              children: [
                for (final v in [null, ...values])
                  ListTile(
                    key: Key('rows.value.${v ?? '*'}'),
                    minTileHeight: SfaSize.listRow,
                    title: Text(v ?? context.l10n.skuAny),
                    trailing: v == value ? const Icon(Icons.check) : null,
                    onTap: () => Navigator.of(sheet).pop((v,)),
                  ),
              ],
            ),
          ),
        );
        if (picked != null) onChanged(picked.$1);
      },
    ),
  );
}

class _CategoryHeader extends SliverPersistentHeaderDelegate {
  const _CategoryHeader(this.title, this.count);

  final String title;
  final int count;

  @override
  double get minExtent => SfaSize.minTouchTarget;

  @override
  double get maxExtent => SfaSize.minTouchTarget;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlaps) {
    final c = SfaColors.of(context);
    return Container(
      color: c.background,
      padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.l),
      alignment: Alignment.centerLeft,
      child: Text(
        '$title · $count',
        style: Theme.of(context).textTheme.titleSmall,
      ),
    );
  }

  @override
  bool shouldRebuild(_CategoryHeader old) =>
      old.title != title || old.count != count;
}

/// What one SKU row shows, taken from the visit state: it rebuilds only when this changes.
class _RowData extends Equatable {
  const _RowData({
    required this.status,
    required this.values,
    required this.visible,
    required this.errors,
    required this.photos,
    required this.processing,
    required this.editable,
    required this.lastPrices,
  });

  factory _RowData.of(VisitState state, Block block, String product) {
    final values = state.content?.productAnswers[product] ?? const {};
    final photos = state.content?.photos ?? const {};
    return _RowData(
      status: rowStatus(state, block, product),
      values: values,
      visible: [
        for (final q in block.questions)
          state.visibility[visibilityKey(q.key, product)] == true,
      ],
      errors: shownErrors(state, product: product),
      photos: {
        for (final q in block.questions.whereType<PhotoQuestion>())
          q.key: [
            for (final p in photos[q.key] ?? const <PhotoRow>[])
              if (_photoIds(values[q.key]).contains(p.id)) p,
          ],
      },
      processing: {
        for (final q in block.questions.whereType<PhotoQuestion>())
          q.key: state.processing[visibilityKey(q.key, product)] ?? 0,
      },
      editable: state.isEditable,
      // A hint helps to type a price; a finished visit is only read (ADR-0072).
      lastPrices: state.isEditable && state.lastPrices.isNotEmpty
          ? {
              for (final q in block.questions.whereType<MoneyQuestion>())
                q.key: ?state.lastPrices[lastPriceKey(product, q.key)],
            }
          : const {},
    );
  }

  final RowStatus status;
  final Map<String, Object?> values;

  /// Visibility of each question of the block, in block order.
  final List<bool> visible;
  final Map<String, AnswerErrorCode> errors;
  final Map<String, List<PhotoRow>> photos;
  final Map<String, int> processing;
  final bool editable;

  /// Last prices of the row's `money` questions by question key (RFC-4 «Быстрые действия»).
  final Map<String, LastPriceRow> lastPrices;

  @override
  List<Object?> get props => [
    status,
    values,
    visible,
    errors,
    photos,
    processing,
    editable,
    lastPrices,
  ];
}

Set<String> _photoIds(Object? value) =>
    value is List ? {...value.whereType<String>()} : const {};

/// One SKU (RFC-4 «Строка SKU»): the status mark, the name on up to two lines with brand, volume
/// and code under it, the first question in the row and the others under it once it is answered.
class _ProductRow extends StatelessWidget {
  const _ProductRow({
    super.key,
    required this.work,
    required this.block,
    required this.item,
    required this.currency,
    required this.visitDate,
    required this.onAnswered,
    required this.onFieldLeft,
  });

  final FieldWork work;
  final Block block;
  final SnapshotItem item;
  final String currency;
  final String visitDate;
  final void Function(String product, Question question) onAnswered;

  /// The worker left a typed field of the row.
  final void Function(String product) onFieldLeft;

  @override
  Widget build(BuildContext context) =>
      BlocSelector<VisitBloc, VisitState, _RowData>(
        selector: (state) => _RowData.of(state, block, item.id),
        builder: (context, data) =>
            _RowView(row: this, data: data, key: Key('product.${item.id}')),
      );
}

class _RowView extends StatelessWidget {
  const _RowView({super.key, required this.row, required this.data});

  final _ProductRow row;
  final _RowData data;

  @override
  Widget build(BuildContext context) {
    final c = SfaColors.of(context);
    final text = Theme.of(context).textTheme;
    final item = row.item;
    final questions = [
      for (final (i, q) in row.block.questions.indexed)
        if (data.visible[i]) q,
    ];
    final first = questions.firstOrNull;
    final rest = first == null || data.values[first.key] == null
        ? const <Question>[]
        : questions.skip(1).toList();
    final details = [
      ?brandOf(item),
      if (item.attrs['volume'] case final String v when v.isNotEmpty) v,
      item.externalCode,
    ].join(' · ');
    final (icon, color, label) = switch (data.status) {
      RowStatus.empty => (
        Icons.radio_button_unchecked,
        c.textSecondary,
        context.l10n.skuRowNotFilled,
      ),
      RowStatus.done => (
        SfaStatus.success.icon,
        c.success,
        context.l10n.skuRowFilled,
      ),
      RowStatus.gap => (
        SfaStatus.warning.icon,
        c.warning,
        context.l10n.skuRowGap,
      ),
    };
    return DecoratedBox(
      decoration: BoxDecoration(
        color: c.surface,
        border: Border(bottom: BorderSide(color: c.border)),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(
          horizontal: SfaSpacing.l,
          vertical: SfaSpacing.m,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  icon,
                  key: Key('product.status.${data.status.name}'),
                  color: color,
                  semanticLabel: label,
                ),
                const SizedBox(width: SfaSpacing.m),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        item.name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: text.bodyLarge,
                      ),
                      Text(
                        details,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: text.bodySmall?.copyWith(color: c.textSecondary),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (first != null) ...[
              const SizedBox(height: SfaSpacing.s),
              _field(context, first, inline: true),
            ],
            for (final q in rest) ...[
              const SizedBox(height: SfaSpacing.m),
              _field(context, q, inline: false),
            ],
          ],
        ),
      ),
    );
  }

  Widget _field(BuildContext context, Question q, {required bool inline}) {
    final c = SfaColors.of(context);
    final text = Theme.of(context).textTheme;
    final code = data.errors[q.key];
    final product = row.item.id;
    final typed =
        q is NumberQuestion || q is MoneyQuestion || q is TextQuestion;
    final input = q is PhotoQuestion
        ? PhotoAnswer(
            work: row.work,
            question: q,
            photos: data.photos[q.key] ?? const [],
            processing: data.processing[q.key] ?? 0,
            product: product,
            readOnly: !data.editable,
          )
        // A finished visit is read, not changed (RFC-4 «Завершение»).
        : IgnorePointer(
            ignoring: !data.editable,
            child: answerField(
              question: q,
              value: data.values[q.key],
              currency: row.currency,
              visitDate: row.visitDate,
              onChanged: (v) {
                if (!data.editable) return;
                row.onAnswered(product, q);
                context.read<VisitBloc>().add(
                  AnswerChanged(q.key, v, product: product),
                );
              },
            ),
          );
    final field = typed
        ? Focus(
            canRequestFocus: false,
            skipTraversal: true,
            onFocusChange: (focused) {
              if (!focused) row.onFieldLeft(product);
            },
            child: input,
          )
        : input;
    return Column(
      key: Key('question.${q.key}'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // The first question of a block is usually «on the shelf»: the row names the SKU, the
        // label of a yes/no in the row would only take space.
        if (!inline || q is! BooleanQuestion)
          Padding(
            padding: const EdgeInsets.only(bottom: SfaSpacing.xs),
            child: Text(
              q.required ? '${q.label} *' : q.label,
              style: text.bodyMedium,
            ),
          ),
        field,
        if (data.lastPrices[q.key] case final price?)
          Padding(
            padding: const EdgeInsets.only(top: SfaSpacing.xs),
            child: Text(
              lastPriceHint(
                price,
                row.currency,
                decimalSeparator(context),
                context.l10n,
              ),
              key: const Key('question.last_price'),
              style: text.bodySmall?.copyWith(color: c.textSecondary),
            ),
          ),
        if (code != null)
          Padding(
            padding: const EdgeInsets.only(top: SfaSpacing.xs),
            child: Row(
              key: const Key('question.error'),
              children: [
                Icon(
                  SfaStatus.warning.icon,
                  color: c.warning,
                  size: SfaSize.iconSmall,
                ),
                const SizedBox(width: SfaSpacing.xs),
                Flexible(
                  child: Text(
                    errorText(q, code, context.l10n, visitDate: row.visitDate),
                    style: TextStyle(color: c.warning),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// The hint under a `money` field of a SKU (S5-10): «Last time: 4,99 PLN (14.10)» with the region's
/// [separator]. Only shown, never put into the field: the worker types what is on the shelf now.
String lastPriceHint(
  LastPriceRow price,
  String currency,
  String separator,
  AppLocalizations l10n,
) {
  final value = price.value.replaceFirst('.', separator);
  final date = price.date.split('-');
  final day = date.length == 3 ? ' (${date[2]}.${date[1]})' : '';
  return l10n.lastPrice('$value${currency.isEmpty ? '' : ' $currency'}$day');
}
