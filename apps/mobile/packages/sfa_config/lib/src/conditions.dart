// Condition evaluator (RFC-2 «Язык условий»): template applicability, the SKU snapshot of a
// per_product block and visibility of blocks and questions in one top-down pass. @sfa/config
// implements the same algorithm; both run the shared fixtures in contracts/fixtures/conditions/.
import 'decimal.dart';
import 'generated/visit_answers.g.dart';
import 'generated/visit_config.g.dart';

/// Outlet or SKU attributes by name, as imported. A missing attribute and `null` have no value.
typedef Attributes = Map<String, Object?>;

/// A SKU of the outlet assortment or of a visit snapshot.
final class Product {
  const Product({required this.id, this.attrs = const {}});

  final String id;
  final Attributes attrs;
}

/// `key` for a block or a question of a single block, `key@sku` for a question of a per_product
/// block.
String visibilityKey(String key, [String? product]) =>
    product == null ? key : '$key@$product';

/// How a value compares. A question compares by its type; an attribute has no declared type and
/// compares by its JSON value: a number as `number`, a string as `text`, an array as
/// `multiselect`.
enum _Kind { boolean, decimal, date, string, set, none }

/// A value a condition reads; `null` when there is none (no answer, hidden, no attribute).
typedef _Value = ({_Kind kind, Object? value});

final class _Scope {
  const _Scope({required this.outlet, this.product, this.question = _none});

  final Attributes outlet;
  final Product? product;
  final _Value? Function(String key) question;
}

_Value? _none(String key) => null;

_Kind _questionKind(Question q) => switch (q) {
  BooleanQuestion() => _Kind.boolean,
  NumberQuestion() || MoneyQuestion() => _Kind.decimal,
  DateQuestion() => _Kind.date,
  TextQuestion() || SelectQuestion() => _Kind.string,
  MultiselectQuestion() => _Kind.set,
  PhotoQuestion() || DaterangeQuestion() => _Kind.none,
};

_Value? _attribute(Attributes attrs, String name) => switch (attrs[name]) {
  null => null,
  final bool v => (kind: _Kind.boolean, value: v),
  final num v => (kind: _Kind.decimal, value: v),
  final String v => (kind: _Kind.string, value: v),
  final List<Object?> v => (kind: _Kind.set, value: v),
  final Object v => (kind: _Kind.none, value: v),
};

/// An empty photo or multiselect list and an empty text are no answer (ADR-0016, ADR-0025
/// п. 3).
bool isNoAnswer(Question q, Object? value) =>
    ((q is PhotoQuestion || q is MultiselectQuestion) &&
        value is List &&
        value.isEmpty) ||
    (q is TextQuestion && value == '');

/// Order of a value and a literal; `null` when they do not compare.
int? _order(_Kind kind, Object? value, Object? literal) {
  switch (kind) {
    case _Kind.boolean:
      return value is bool && literal is bool
          ? (value ? 1 : 0) - (literal ? 1 : 0)
          : null;
    case _Kind.decimal:
      final a = decimal(value);
      final b = decimal(literal);
      return a == null || b == null ? null : compareDecimals(a, b);
    case _Kind.date:
    case _Kind.string:
      return value is String && literal is String
          ? value.compareTo(literal).sign
          : null;
    case _Kind.set:
    case _Kind.none:
      return null;
  }
}

bool _compare(Op op, _Value? source, Object? literal) {
  // With no value only not_answered is true (RFC-2, semantics 2).
  if (source == null) return op == Op.notAnswered;
  final (:kind, :value) = source;
  switch (op) {
    case Op.answered:
      return true;
    case Op.notAnswered:
      return false;
    case Op.eq:
      return _order(kind, value, literal) == 0;
    case Op.neq:
      final o = _order(kind, value, literal);
      return o != null && o != 0;
    case Op.inValue:
    case Op.nin:
      if (literal is! List) return false;
      final orders = [for (final l in literal) _order(kind, value, l)];
      if (orders.contains(null)) return false;
      return op == Op.inValue ? orders.contains(0) : !orders.contains(0);
    case Op.contains:
      return kind == _Kind.set &&
          value is List &&
          literal is String &&
          value.contains(literal);
    case Op.gt:
    case Op.gte:
    case Op.lt:
    case Op.lte:
      if (kind != _Kind.decimal && kind != _Kind.date) return false;
      final o = _order(kind, value, literal);
      if (o == null) return false;
      return switch (op) {
        Op.gt => o > 0,
        Op.gte => o >= 0,
        Op.lt => o < 0,
        _ => o <= 0,
      };
  }
}

bool _evaluate(Condition? condition, _Scope scope) => switch (condition) {
  null => true,
  AllCondition(:final all) => all.every((c) => _evaluate(c, scope)),
  AnyCondition(:final any) => any.any((c) => _evaluate(c, scope)),
  NotCondition(:final notValue) => !_evaluate(notValue, scope),
  QuestionCompare(:final q, :final op, :final value) => _compare(
    op,
    scope.question(q),
    value,
  ),
  OutletAttrCompare(:final attr, :final op, :final value) => _compare(
    op,
    _attribute(scope.outlet, attr),
    value,
  ),
  ProductAttrCompare(:final productAttr, :final op, :final value) => _compare(
    op,
    switch (scope.product) {
      null => null,
      final p => _attribute(p.attrs, productAttr),
    },
    value,
  ),
};

/// Whether a visit by [template] can start at the outlet (`applies_to`; none — everywhere).
bool templateApplies(Template template, Attributes outlet) =>
    _evaluate(template.appliesTo, _Scope(outlet: outlet));

/// SKU of a per_product block for a visit: the outlet [assortment] of its product list filtered
/// by `product_filter`, in assortment order (RFC-2 «Фильтр SKU»).
List<Product> productSnapshot(
  RepeatPerProduct repeat,
  Attributes outlet,
  List<Product> assortment,
) => [
  for (final p in assortment)
    if (_evaluate(repeat.productFilter, _Scope(outlet: outlet, product: p))) p,
];

/// Visibility of blocks and questions of [template] in one top-down pass (RFC-2 «Язык условий»),
/// by [visibilityKey]: every block, every question of a single block, and every question of a
/// per_product block for each SKU of its snapshot.
///
/// [snapshots] are SKU of each per_product block by block key, fixed at the visit start
/// ([productSnapshot]). A condition sees only questions above it: a hidden or unanswered one has
/// no value. Inside a per_product block a question of the same block gives its answer for the
/// same SKU; a question of a per_product block has no value anywhere else.
Map<String, bool> computeVisibility(
  Template template, {
  required Attributes outlet,
  required Map<String, List<Product>> snapshots,
  required List<Answer> answers,
}) {
  final byKey = <String, List<Answer>>{};
  for (final a in answers) {
    (byKey[a.key] ??= []).add(a);
  }
  // The first answer counts, as in validateAnswers: later ones are duplicates.
  _Value? answer(Question q, String? product) {
    for (final a in byKey[q.key] ?? const <Answer>[]) {
      if (a.product == product && !isNoAnswer(q, a.value)) {
        return (kind: _questionKind(q), value: a.value);
      }
    }
    return null;
  }

  final visible = <String, bool>{};
  final above = <String, ({Question question, Block block})>{};
  _Scope scope([Block? block, Product? product]) => _Scope(
    outlet: outlet,
    product: product,
    question: (key) {
      final ref = above[key];
      if (ref == null) return null;
      if (ref.block.repeat is RepeatSingle) {
        return visible[key] == true ? answer(ref.question, null) : null;
      }
      if (!identical(ref.block, block) || product == null) return null;
      return visible[visibilityKey(key, product.id)] == true
          ? answer(ref.question, product.id)
          : null;
    },
  );

  for (final block in template.blocks) {
    final shown = _evaluate(block.visibleIf, scope());
    visible[block.key] = shown;
    final products = block.repeat is RepeatSingle
        ? null
        : snapshots[block.key] ?? const <Product>[];
    for (final q in block.questions) {
      if (products == null) {
        visible[q.key] = shown && _evaluate(q.visibleIf, scope(block));
      } else {
        for (final p in products) {
          visible[visibilityKey(q.key, p.id)] =
              shown && _evaluate(q.visibleIf, scope(block, p));
        }
      }
      above[q.key] = (question: q, block: block);
    }
  }
  return visible;
}

/// Names of the attributes the visibility conditions of a template read (ADR-0027 п. 1), as in
/// `@sfa/config`: `attr` of the outlet in `visible_if` of any block or question, and
/// `product_attr` of each per_product block in `visible_if` of its questions. The device sends
/// only these in the visit context. `applies_to` and `product_filter` are not counted: they are
/// applied before the visit; `product_attr` has no value outside a per_product question. Names are
/// unique and sorted; every per_product block has an entry, an empty one when its questions read
/// no SKU attribute.
typedef ConditionAttributes = ({
  List<String> outlet,
  Map<String, List<String>> products,
});

void _collectAttributes(
  Condition? condition,
  Set<String> outlet,
  Set<String>? product,
) {
  switch (condition) {
    case null || QuestionCompare():
      return;
    case AllCondition(:final all):
      for (final c in all) {
        _collectAttributes(c, outlet, product);
      }
    case AnyCondition(:final any):
      for (final c in any) {
        _collectAttributes(c, outlet, product);
      }
    case NotCondition(:final notValue):
      _collectAttributes(notValue, outlet, product);
    case OutletAttrCompare(:final attr):
      outlet.add(attr);
    case ProductAttrCompare(:final productAttr):
      product?.add(productAttr);
  }
}

List<String> _sorted(Set<String> names) => names.toList()..sort();

/// [ConditionAttributes] of [template].
ConditionAttributes conditionAttributes(Template template) {
  final outlet = <String>{};
  final products = <String, List<String>>{};
  for (final block in template.blocks) {
    _collectAttributes(block.visibleIf, outlet, null);
    final product = block.repeat is RepeatPerProduct ? <String>{} : null;
    for (final q in block.questions) {
      _collectAttributes(q.visibleIf, outlet, product);
    }
    if (product != null) products[block.key] = _sorted(product);
  }
  return (outlet: _sorted(outlet), products: products);
}
