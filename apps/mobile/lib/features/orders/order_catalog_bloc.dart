import 'dart:async';

import 'package:flutter_bloc/flutter_bloc.dart';

import '../../data/db/database.dart';
import '../../data/orders.dart';
import 'group_tree.dart';
import 'order_snapshot.dart';
import 'quantity_form.dart';

sealed class OrderCatalogEvent {
  const OrderCatalogEvent();
}

final class CatalogOpened extends OrderCatalogEvent {
  const CatalogOpened();
}

final class _CatalogChanged extends OrderCatalogEvent {
  const _CatalogChanged();
}

/// The search text as typed; applied after [OrderCatalogBloc.searchDelay] (spec §9.5).
final class SearchTyped extends OrderCatalogEvent {
  const SearchTyped(this.text);

  final String text;
}

final class _SearchApplied extends OrderCatalogEvent {
  const _SearchApplied(this.text);

  final String text;
}

final class HideOutOfStockToggled extends OrderCatalogEvent {
  const HideOutOfStockToggled();
}

/// The groups checked in the tree, applied by «Show» (spec §9.4).
final class GroupsApplied extends OrderCatalogEvent {
  const GroupsApplied(this.groups);

  final Set<String> groups;
}

/// «Reset»: every filter off (spec §9.4).
final class FiltersReset extends OrderCatalogEvent {
  const FiltersReset();
}

/// A product tapped: picked or unpicked; out of stock — «Out of stock» (spec §9.6).
final class ProductTapped extends OrderCatalogEvent {
  const ProductTapped(this.productId);

  final String productId;
}

/// «Select all»: the products shown now with stock (spec §9.6).
final class SelectAllTapped extends OrderCatalogEvent {
  const SelectAllTapped();
}

/// «Save» of «Quantity» (spec §9.6): the lines are stored, the selection is cleared.
final class CatalogLinesSaved extends OrderCatalogEvent {
  const CatalogLinesSaved(this.changes);

  final List<LineChange> changes;
}

enum CatalogStage { loading, unavailable, ready }

class OrderCatalogState {
  OrderCatalogState({
    this.stage = CatalogStage.loading,
    this.snapshot = const OrderSnapshot(),
    this.items = const [],
    GroupTree? tree,
    this.query = '',
    this.hideOutOfStock = false,
    this.groups = const {},
    this.selected = const {},
    this.outOfStock = 0,
    this.saveFailed = 0,
  }) : tree = tree ?? GroupTree(const []);

  final CatalogStage stage;
  final OrderSnapshot snapshot;

  /// The catalog of the warehouse of the draft, by name (spec §9.3).
  final List<CatalogItem> items;
  final GroupTree tree;

  /// The search applied (spec §9.5).
  final String query;
  final bool hideOutOfStock;

  /// Groups checked (spec §9.4).
  final Set<String> groups;

  /// Products picked, also those the filters hide now (spec §9.4).
  final Set<String> selected;

  /// Counters of «Out of stock» and «Failed to save changes».
  final int outOfStock;
  final int saveFailed;

  bool get filtersActive => hideOutOfStock || groups.isNotEmpty;

  /// The products shown: search, filters and groups together (spec §9.3 p. 3).
  late final List<CatalogItem> visible = [
    for (final i in items)
      if (matches(i, groups)) i,
  ];

  /// [item] passes the search, «Hide out of stock» and the groups [checked].
  bool matches(CatalogItem item, Set<String> checked) {
    if (hideOutOfStock && item.stock <= 0) return false;
    if (!GroupTree.passes(item, checked)) return false;
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return true;
    return item.product.name.toLowerCase().contains(q) ||
        item.product.externalCode.toLowerCase().contains(q);
  }

  /// How many products the groups [checked] would show: «Show · N products».
  int countWith(Set<String> checked) =>
      items.where((i) => matches(i, checked)).length;

  /// The picked products in the order of the list.
  List<PickItem> get picked => [
    for (final i in items)
      if (selected.contains(i.id)) snapshot.pick(i),
  ];

  OrderCatalogState copyWith({
    CatalogStage? stage,
    OrderSnapshot? snapshot,
    List<CatalogItem>? items,
    GroupTree? tree,
    String? query,
    bool? hideOutOfStock,
    Set<String>? groups,
    Set<String>? selected,
    int? outOfStock,
    int? saveFailed,
  }) => OrderCatalogState(
    stage: stage ?? this.stage,
    snapshot: snapshot ?? this.snapshot,
    items: items ?? this.items,
    tree: tree ?? this.tree,
    query: query ?? this.query,
    hideOutOfStock: hideOutOfStock ?? this.hideOutOfStock,
    groups: groups ?? this.groups,
    selected: selected ?? this.selected,
    outOfStock: outOfStock ?? this.outOfStock,
    saveFailed: saveFailed ?? this.saveFailed,
  );
}

/// The catalog of a draft (spec §9, RFC-4 «Заказы» «Каталог»): its warehouse, search, filters and
/// the tree of groups for one session of the catalog, picking several products.
class OrderCatalogBloc extends Bloc<OrderCatalogEvent, OrderCatalogState> {
  OrderCatalogBloc({
    required this._orders,
    required this._outlet,
    required this.userId,
    required this.projectId,
    required this.outletId,
    DateTime Function()? clock,
  }) : _clock = clock ?? DateTime.now,
       super(OrderCatalogState()) {
    on<CatalogOpened>(_opened);
    on<_CatalogChanged>((_, emit) {
      final next = _reloads.then((_) => emit.isDone ? null : _reload(emit));
      _reloads = next.catchError((Object _) {});
      return next;
    });
    on<SearchTyped>((e, _) {
      _search?.cancel();
      _search = Timer(searchDelay, () {
        if (!isClosed) add(_SearchApplied(e.text));
      });
    });
    on<_SearchApplied>((e, emit) => emit(state.copyWith(query: e.text)));
    on<HideOutOfStockToggled>(
      (_, emit) => emit(state.copyWith(hideOutOfStock: !state.hideOutOfStock)),
    );
    on<GroupsApplied>((e, emit) => emit(state.copyWith(groups: e.groups)));
    on<FiltersReset>(
      (_, emit) => emit(state.copyWith(hideOutOfStock: false, groups: {})),
    );
    on<ProductTapped>(_tapped);
    on<SelectAllTapped>((_, emit) {
      emit(
        state.copyWith(
          selected: {
            ...state.selected,
            for (final i in state.visible)
              if (i.stock > 0) i.id,
          },
        ),
      );
    });
    on<CatalogLinesSaved>((e, emit) async {
      try {
        await _orders.saveLines(userId, outletId, e.changes);
      } on Object {
        emit(state.copyWith(saveFailed: state.saveFailed + 1));
        return;
      }
      emit(state.copyWith(selected: {}));
    });
  }

  /// The pause after typing before the search applies (spec §9.5: about 500 ms).
  static const searchDelay = Duration(milliseconds: 500);

  final OrderData _orders;
  final Future<OutletRow?> Function(String id) _outlet;
  final String userId;
  final String projectId;
  final String outletId;
  final DateTime Function() _clock;

  StreamSubscription<void>? _sources;
  Timer? _search;
  Future<void> _reloads = Future.value();

  Future<void> _opened(CatalogOpened _, Emitter<OrderCatalogState> emit) async {
    await _reload(emit);
    await _sources?.cancel();
    _sources = _orders.watchDraftSources().skip(1).listen((_) {
      if (!isClosed) add(const _CatalogChanged());
    });
  }

  Future<void> _reload(Emitter<OrderCatalogState> emit) async {
    final snapshot = await OrderSnapshot.load(
      _orders,
      _outlet,
      userId: userId,
      projectId: projectId,
      outletId: outletId,
      now: _clock(),
    );
    final warehouse = snapshot.draft?.warehouseId;
    final items = warehouse == null
        ? const <CatalogItem>[]
        : await _orders.catalogItems(warehouse);
    final ids = {for (final i in items) i.id};
    emit(
      state.copyWith(
        stage: snapshot.catalogReady
            ? CatalogStage.ready
            : CatalogStage.unavailable,
        snapshot: snapshot,
        items: items,
        tree: GroupTree(await _orders.productGroups()),
        // A product gone from the warehouse is no longer picked.
        selected: state.selected.where(ids.contains).toSet(),
      ),
    );
  }

  void _tapped(ProductTapped e, Emitter<OrderCatalogState> emit) {
    final item = state.items.where((i) => i.id == e.productId).firstOrNull;
    if (item == null) return;
    final selected = {...state.selected};
    if (selected.remove(item.id)) {
      emit(state.copyWith(selected: selected));
    } else if (item.stock <= 0) {
      emit(state.copyWith(outOfStock: state.outOfStock + 1));
    } else {
      emit(state.copyWith(selected: selected..add(item.id)));
    }
  }

  @override
  Future<void> close() async {
    _search?.cancel();
    await _sources?.cancel();
    return super.close();
  }
}
