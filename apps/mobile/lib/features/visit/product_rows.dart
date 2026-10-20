import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../../data/visits.dart' show SnapshotItem;
import 'visit_bloc.dart';

/// The status chips of a per_product block (RFC-4 «Навигация по списку»).
enum RowFilter { all, unfilled, gaps }

/// The mark at the left of a SKU row (RFC-4 «Строка SKU»): empty, filled in, has a gap.
enum RowStatus { empty, done, gap }

/// What the list of a per_product block shows: the status chip, a brand, a category and the
/// search by name and `external_code`.
class RowFilters {
  const RowFilters({
    this.status = RowFilter.all,
    this.brand,
    this.category,
    this.query = '',
  });

  final RowFilter status;
  final String? brand;
  final String? category;
  final String query;

  RowFilters copyWith({
    RowFilter? status,
    String? Function()? brand,
    String? Function()? category,
    String? query,
  }) => RowFilters(
    status: status ?? this.status,
    brand: brand == null ? this.brand : brand(),
    category: category == null ? this.category : category(),
    query: query ?? this.query,
  );
}

String? brandOf(SnapshotItem item) => _string(item.attrs['brand']);

String? categoryOf(SnapshotItem item) => _string(item.attrs['category']);

String? _string(Object? value) =>
    value is String && value.isNotEmpty ? value : null;

/// SKU of [block] with an error of the validator now.
Set<String> productsWithErrors(VisitState state, Block block) {
  final keys = {block.key, for (final q in block.questions) q.key};
  return {
    for (final e in state.errors)
      if (e.product != null && keys.contains(e.key)) e.product!,
  };
}

/// Where the row of SKU [product] of [block] stands. A started row is filled in when the
/// validator finds nothing in it and has a gap otherwise; a row that is not started is empty
/// until a finish check lists it (a required block needs every SKU).
RowStatus rowStatus(
  VisitState state,
  Block block,
  String product, [
  Set<String>? withErrors,
]) {
  if (rowStarted(state, block, product)) {
    final failed = withErrors ?? productsWithErrors(state, block);
    return failed.contains(product) ? RowStatus.gap : RowStatus.done;
  }
  final listed =
      state.gaps?.any(
        (g) => g.block.key == block.key && g.product == product,
      ) ??
      false;
  return listed ? RowStatus.gap : RowStatus.empty;
}

/// Whether an answer starts the row of SKU [product] of [block] (`startedScopes` of sfa_config).
bool rowStarted(VisitState state, Block block, String product) =>
    state.started.contains(visibilityKey(block.key, product));

/// The rows of [items] that pass [filters], in their order. [status] gives the status of a SKU,
/// [started] whether an answer starts its row: «Not filled» are the rows not started, also those
/// a finish check marks as gaps.
List<SnapshotItem> filterRows(
  List<SnapshotItem> items,
  RowFilters filters,
  RowStatus Function(String product) status,
  bool Function(String product) started,
) {
  final query = filters.query.trim().toLowerCase();
  return [
    for (final item in items)
      if ((filters.brand == null || brandOf(item) == filters.brand) &&
          (filters.category == null || categoryOf(item) == filters.category) &&
          (query.isEmpty ||
              item.name.toLowerCase().contains(query) ||
              item.externalCode.toLowerCase().contains(query)) &&
          switch (filters.status) {
            RowFilter.all => true,
            RowFilter.unfilled => !started(item.id),
            RowFilter.gaps => status(item.id) == RowStatus.gap,
          })
        item,
  ];
}

/// The question «Mark the rest» answers: the first one of [block], when it is a `boolean`
/// (RFC-4 «Быстрые действия»); null otherwise.
BooleanQuestion? markRestQuestion(Block block) =>
    switch (block.questions.firstOrNull) {
      final BooleanQuestion q => q,
      _ => null,
    };

/// SKU of [rows] that «Mark the rest» answers: the rows not started whose first question is
/// shown, also after a finish check marked them as gaps.
List<String> restToMark(
  VisitState state,
  Block block,
  List<SnapshotItem> rows,
) {
  final question = markRestQuestion(block);
  if (question == null) return const [];
  return [
    for (final item in rows)
      if (state.visibility[visibilityKey(question.key, item.id)] == true &&
          !rowStarted(state, block, item.id))
        item.id,
  ];
}
