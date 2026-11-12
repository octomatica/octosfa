import '../../data/db/database.dart';
import '../../data/orders.dart' show CatalogItem;

/// How much of a group the filter takes (spec §9.4): the whole group, part of it, or nothing.
enum GroupCheck { full, partial, none }

/// A group of the tree with its depth, in the order of the sheet.
typedef GroupEntry = ({ProductGroupRow group, int depth});

/// The tree of product groups of the catalog filter (spec §9.4). Siblings go by sort index, those
/// without one last by name; a group whose parent is not on the phone is a root.
///
/// The filter is the set of groups checked: checking a group checks all its descendants;
/// unchecking one unchecks its descendants and every ancestor, which then is partial and no longer
/// counts. A product passes when it is linked directly to a checked group, so a checked parent
/// takes the products of all its descendants (spec §20 No. 14).
class GroupTree {
  GroupTree(List<ProductGroupRow> groups) {
    final ids = {for (final g in groups) g.id};
    for (final g in groups) {
      final parent = g.parentId;
      if (parent != null && parent != g.id && ids.contains(parent)) {
        _parent[g.id] = parent;
        (_children[parent] ??= []).add(g);
      } else {
        _roots.add(g);
      }
    }
    for (final list in [_roots, ..._children.values]) {
      list.sort(_bySortIndex);
    }
    void walk(ProductGroupRow g, int depth, Set<String> seen) {
      if (!seen.add(g.id)) return;
      entries.add((group: g, depth: depth));
      for (final c in _children[g.id] ?? const <ProductGroupRow>[]) {
        walk(c, depth + 1, seen);
      }
    }

    final seen = <String>{};
    for (final r in _roots) {
      walk(r, 0, seen);
    }
  }

  final _roots = <ProductGroupRow>[];
  final _children = <String, List<ProductGroupRow>>{};
  final _parent = <String, String>{};

  /// Every group reachable from a root, depth first, in the order of the sheet.
  final entries = <GroupEntry>[];

  static int _bySortIndex(ProductGroupRow a, ProductGroupRow b) {
    final x = a.sortIndex;
    final y = b.sortIndex;
    if (x != null && y != null && x != y) return x.compareTo(y);
    if (x != null && y == null) return -1;
    if (x == null && y != null) return 1;
    final byName = a.name.toLowerCase().compareTo(b.name.toLowerCase());
    return byName != 0 ? byName : a.id.compareTo(b.id);
  }

  /// [id] and all its descendants.
  Set<String> subtree(String id) {
    final out = <String>{};
    void walk(String g) {
      if (!out.add(g)) return;
      for (final c in _children[g] ?? const <ProductGroupRow>[]) {
        walk(c.id);
      }
    }

    walk(id);
    return out;
  }

  Iterable<String> _ancestors(String id) sync* {
    final seen = {id};
    var p = _parent[id];
    while (p != null && seen.add(p)) {
      yield p;
      p = _parent[p];
    }
  }

  /// [checked] after a tap on [id]: a checked group goes with its descendants and ancestors, any
  /// other is checked with its descendants.
  Set<String> toggle(Set<String> checked, String id) {
    final sub = subtree(id);
    if (checked.contains(id)) {
      return {...checked}
        ..removeAll(sub)
        ..removeAll(_ancestors(id));
    }
    return {...checked, ...sub};
  }

  GroupCheck check(Set<String> checked, String id) {
    if (checked.contains(id)) return GroupCheck.full;
    return subtree(id).any(checked.contains)
        ? GroupCheck.partial
        : GroupCheck.none;
  }

  /// Checked groups whose parent is not checked: the number on the «Groups» chip.
  int chosen(Set<String> checked) => checked
      .where((id) => _parent[id] == null || !checked.contains(_parent[id]))
      .length;

  /// [item] passes the group filter [checked]; no group checked — every item does.
  static bool passes(CatalogItem item, Set<String> checked) =>
      checked.isEmpty || item.groups.any(checked.contains);

  /// Items of [items] in the group [id] or any of its descendants.
  int count(String id, List<CatalogItem> items) {
    final sub = subtree(id);
    return items.where((i) => i.groups.any(sub.contains)).length;
  }
}
