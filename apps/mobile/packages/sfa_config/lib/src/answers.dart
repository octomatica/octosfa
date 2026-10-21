// Answer validation (RFC-2 «Валидация», steps 1–5; ADR-0016, ADR-0025). @sfa/config implements
// the same algorithm; both run the shared fixtures in contracts/fixtures/answers/.
import 'conditions.dart';
import 'decimal.dart';
import 'generated/visit_answers.g.dart';
import 'generated/visit_config.g.dart';

// [Answer], [AnswerError] and [AnswerErrorCode] are generated from
// contracts/visit-answers.schema.json, the schema of the mobile API too (ADR-0017).

/// What the answers of a visit are checked against besides the template (ADR-0025 п. 1).
final class AnswerContext {
  const AnswerContext({
    this.outlet = const {},
    this.snapshots = const {},
    this.date,
  });

  /// Attributes of the visit outlet.
  final Attributes outlet;

  /// SKU of each per_product block by block key, fixed at the visit start ([productSnapshot]). A
  /// template with a per_product block throws [ArgumentError] without its snapshot: an empty one
  /// is `[]`.
  final Map<String, List<Product>> snapshots;

  /// Local date of the visit start in the outlet time zone, `YYYY-MM-DD`. Relative date bounds
  /// (`"-30d"`) count from it; checking an answer against such a bound throws [ArgumentError]
  /// without it.
  final String? date;
}

final _uuid = RegExp(
  r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  caseSensitive: false,
);

// Dates are compared as days since 1970-01-01 of the proleptic Gregorian calendar.
final _isoDate = RegExp(r'^([0-9]{4})-([0-9]{2})-([0-9]{2})$');
final _relativeDate = RegExp(r'^([+-])([0-9]+)d$');

int _daysFromCivil(int year, int month, int day) {
  final y = month <= 2 ? year - 1 : year;
  final era = (y >= 0 ? y : y - 399) ~/ 400;
  final yoe = y - era * 400;
  final doy = (153 * (month + (month > 2 ? -3 : 9)) + 2) ~/ 5 + day - 1;
  final doe = yoe * 365 + yoe ~/ 4 - yoe ~/ 100 + doy;
  return era * 146097 + doe - 719468;
}

bool _isLeap(int y) => (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;

/// Day number of an existing date `YYYY-MM-DD`; `null` for anything else.
int? _day(Object? value) {
  final m = value is String ? _isoDate.firstMatch(value) : null;
  if (m == null) return null;
  final y = int.parse(m.group(1)!);
  final mo = int.parse(m.group(2)!);
  final d = int.parse(m.group(3)!);
  final length = mo == 2
      ? (_isLeap(y) ? 29 : 28)
      : const [4, 6, 9, 11].contains(mo)
      ? 30
      : 31;
  if (mo < 1 || mo > 12 || d < 1 || d > length) return null;
  return _daysFromCivil(y, mo, d);
}

/// Day number of a bound: absolute, or relative to the visit date (ADR-0025 п. 2).
int _bound(String value, String? visitDate) {
  final relative = _relativeDate.firstMatch(value);
  if (relative == null) {
    final d = _day(value);
    if (d == null) throw ArgumentError('date bound $value is not a date');
    return d;
  }
  final visit = _day(visitDate);
  if (visit == null) {
    throw ArgumentError('date bound $value needs the visit date');
  }
  // Beyond 10^8 days every bound is past any date of four-digit years.
  final digits = relative.group(2)!.replaceFirst(RegExp('^0+'), '');
  final n = digits.length > 8 ? 100000000 : int.parse('0$digits');
  return relative.group(1) == '-' ? visit - n : visit + n;
}

/// The date `YYYY-MM-DD` a `min`/`max` bound of a `date` or `daterange` question stands for: an
/// absolute bound as is, a relative one counted from [visitDate] (ADR-0025 п. 2), kept within
/// years 0000–9999. For date pickers; throws [ArgumentError] like the validator.
String dateBound(String bound, String? visitDate) {
  final day = _bound(bound, visitDate).clamp(_firstDay, _lastDay);
  // Civil from days (H. Hinnant), the inverse of _daysFromCivil.
  final z = day + 719468;
  final era = (z >= 0 ? z : z - 146096) ~/ 146097;
  final doe = z - era * 146097;
  final yoe = (doe - doe ~/ 1460 + doe ~/ 36524 - doe ~/ 146096) ~/ 365;
  final doy = doe - (365 * yoe + yoe ~/ 4 - yoe ~/ 100);
  final mp = (5 * doy + 2) ~/ 153;
  final d = doy - (153 * mp + 2) ~/ 5 + 1;
  final m = mp < 10 ? mp + 3 : mp - 9;
  final y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  String two(int n) => n.toString().padLeft(2, '0');
  return '${y.toString().padLeft(4, '0')}-${two(m)}-${two(d)}';
}

final _firstDay = _daysFromCivil(0, 1, 1);
final _lastDay = _daysFromCivil(9999, 12, 31);

AnswerErrorCode? _decimalError(Object? value, Object? min, Object? max) {
  final v = decimal(value);
  if (v == null) return AnswerErrorCode.invalidValue;
  final lo = min == null ? null : decimal(min);
  final hi = max == null ? null : decimal(max);
  if (lo != null && compareDecimals(v, lo) < 0) return AnswerErrorCode.tooSmall;
  if (hi != null && compareDecimals(v, hi) > 0) return AnswerErrorCode.tooLarge;
  return null;
}

AnswerErrorCode? _numberError(NumberQuestion q, Object? value) {
  if (value is! num || !value.isFinite) return AnswerErrorCode.invalidValue;
  final d = decimal(value);
  if (q.integer && d != null && d.point < d.digits.length) {
    return AnswerErrorCode.invalidValue;
  }
  return _decimalError(value, q.min, q.max);
}

AnswerErrorCode? _moneyError(MoneyQuestion q, Object? value) {
  if (value is! String || !decimalString.hasMatch(value)) {
    return AnswerErrorCode.invalidValue;
  }
  return _decimalError(value, q.min, q.max);
}

AnswerErrorCode? _textError(TextQuestion q, Object? value) {
  if (value is! String) return AnswerErrorCode.invalidValue;
  final max = q.maxLength;
  if (max != null && value.runes.length > max) return AnswerErrorCode.tooLong;
  return null;
}

AnswerErrorCode? _multiselectError(MultiselectQuestion q, Object? value) {
  if (value is! List) return AnswerErrorCode.invalidValue;
  final keys = {for (final o in q.options) o.key};
  if (!value.every((v) => v is String && keys.contains(v))) {
    return AnswerErrorCode.invalidValue;
  }
  if (value.toSet().length != value.length) return AnswerErrorCode.invalidValue;
  final min = q.minSelected;
  final max = q.maxSelected;
  if (min != null && value.length < min) return AnswerErrorCode.tooFew;
  if (max != null && value.length > max) return AnswerErrorCode.tooMany;
  return null;
}

AnswerErrorCode? _photoError(PhotoQuestion q, Object? value) {
  if (value is! List) return AnswerErrorCode.invalidValue;
  final ids = <String>[];
  for (final id in value) {
    if (id is! String || !_uuid.hasMatch(id)) {
      return AnswerErrorCode.invalidValue;
    }
    ids.add(id.toLowerCase());
  }
  if (ids.toSet().length != ids.length) return AnswerErrorCode.invalidValue;
  final min = q.minCount;
  final max = q.maxCount;
  if (min != null && ids.length < min) return AnswerErrorCode.tooFew;
  if (max != null && ids.length > max) return AnswerErrorCode.tooMany;
  return null;
}

AnswerErrorCode? _dateError(DateQuestion q, Object? value, String? visit) {
  final d = _day(value);
  if (d == null) return AnswerErrorCode.invalidValue;
  final min = q.min;
  final max = q.max;
  if (min != null && d < _bound(min, visit)) return AnswerErrorCode.tooSmall;
  if (max != null && d > _bound(max, visit)) return AnswerErrorCode.tooLarge;
  return null;
}

AnswerErrorCode? _daterangeError(
  DaterangeQuestion q,
  Object? value,
  String? visit,
) {
  if (value is! Map ||
      value.length != 2 ||
      !value.containsKey('from') ||
      !value.containsKey('to')) {
    return AnswerErrorCode.invalidValue;
  }
  final f = _day(value['from']);
  final t = _day(value['to']);
  if (f == null || t == null) return AnswerErrorCode.invalidValue;
  if (f > t) return AnswerErrorCode.invalidRange;
  final min = q.min;
  final max = q.max;
  final maxDays = q.maxDays;
  if (min != null && f < _bound(min, visit)) return AnswerErrorCode.tooSmall;
  if (max != null && t > _bound(max, visit)) return AnswerErrorCode.tooLarge;
  if (maxDays != null && t - f + 1 > maxDays) {
    return AnswerErrorCode.periodTooLong;
  }
  return null;
}

/// The first failed check of a value by its type (ADR-0025 п. 6).
AnswerErrorCode? _valueError(Question q, Object? value, String? visit) =>
    switch (q) {
      BooleanQuestion() => value is bool ? null : AnswerErrorCode.invalidValue,
      NumberQuestion() => _numberError(q, value),
      MoneyQuestion() => _moneyError(q, value),
      TextQuestion() => _textError(q, value),
      SelectQuestion() =>
        value is String && q.options.any((o) => o.key == value)
            ? null
            : AnswerErrorCode.invalidValue,
      MultiselectQuestion() => _multiselectError(q, value),
      PhotoQuestion() => _photoError(q, value),
      DateQuestion() => _dateError(q, value, visit),
      DaterangeQuestion() => _daterangeError(q, value, visit),
    };

/// What became of one answer (ADR-0025 п. 4).
enum _Kind { unknownKey, unknownProduct, hidden, none, duplicate, answer }

typedef _Outcome = ({_Kind kind, Question? question, AnswerErrorCode? code});

final class _Checked {
  _Checked(this.outcomes, this.started, this.answered, this.visible);

  final List<_Outcome> outcomes;

  /// `key` of a single block or `key@sku` of a per_product block, once an answer starts it.
  final Set<String> started;

  /// [visibilityKey] of each answered question.
  final Set<String> answered;
  final Map<String, bool> visible;
}

_Checked _check(
  Template template,
  List<Answer> answers,
  AnswerContext context,
) {
  for (final block in template.blocks) {
    if (block.repeat is RepeatPerProduct &&
        !context.snapshots.containsKey(block.key)) {
      throw ArgumentError('block ${block.key} needs its SKU snapshot');
    }
  }
  final visible = computeVisibility(
    template,
    outlet: context.outlet,
    snapshots: context.snapshots,
    answers: answers,
  );
  final owner = <String, ({Question question, Block block})>{
    for (final block in template.blocks)
      for (final question in block.questions)
        question.key: (question: question, block: block),
  };

  final started = <String>{};
  final answered = <String>{};
  _Outcome outcome(Answer a) {
    final ref = owner[a.key];
    if (ref == null) {
      return (kind: _Kind.unknownKey, question: null, code: null);
    }
    final (:question, :block) = ref;
    final product = a.product;
    final inSnapshot = switch (block.repeat) {
      RepeatSingle() => product == null,
      RepeatPerProduct() =>
        product != null &&
            (context.snapshots[block.key] ?? const <Product>[]).any(
              (p) => p.id == product,
            ),
    };
    if (!inSnapshot) {
      return (kind: _Kind.unknownProduct, question: question, code: null);
    }
    final at = visibilityKey(a.key, product);
    if (visible[at] != true) {
      return (kind: _Kind.hidden, question: null, code: null);
    }
    if (isNoAnswer(question, a.value)) {
      return (kind: _Kind.none, question: question, code: null);
    }
    started.add(visibilityKey(block.key, product));
    if (!answered.add(at)) {
      return (kind: _Kind.duplicate, question: question, code: null);
    }
    return (
      kind: _Kind.answer,
      question: question,
      code: _valueError(question, a.value, context.date),
    );
  }

  final outcomes = [for (final a in answers) outcome(a)];
  return _Checked(outcomes, started, answered, visible);
}

/// [visibilityKey] of each single block and each SKU of a per_product block that [answers]
/// start, by the rule of [validateAnswers]: for `visitProgress` and the rows of a per_product
/// block on the device (RFC-4 «Блок по SKU»).
Set<String> startedScopes(
  Template template,
  List<Answer> answers,
  AnswerContext context,
) => _check(template, answers, context).started;

/// Whether [answers] start [block] of [template] (for a per_product block — for any SKU), by
/// the rule of [validateAnswers]: a started block needs its required questions, a block that is
/// not started needs nothing unless it is required.
bool isBlockStarted(
  Template template,
  Block block,
  List<Answer> answers, [
  AnswerContext context = const AnswerContext(),
]) {
  final started = _check(template, answers, context).started;
  return started.contains(block.key) ||
      started.any((key) => key.startsWith('${block.key}@'));
}

/// Errors in the answers to one template, ordered as in ADR-0025 п. 8. Empty when the visit is
/// valid. Answers to hidden questions are ignored ([withoutHidden]).
List<AnswerError> validateAnswers(
  Template template,
  List<Answer> answers, [
  AnswerContext context = const AnswerContext(),
]) {
  final checked = _check(template, answers, context);
  final _Checked(:outcomes, :started, :answered, :visible) = checked;
  final errors = <AnswerError>[];
  void error(String key, String? product, AnswerErrorCode code) =>
      errors.add(AnswerError(key: key, code: code, product: product));

  for (final block in template.blocks) {
    // A single block has one «SKU»: none.
    final products = switch (block.repeat) {
      RepeatSingle() => const <String?>[null],
      RepeatPerProduct() => [
        for (final p in context.snapshots[block.key] ?? const <Product>[]) p.id,
      ],
    };
    if (visible[block.key] == true && block.required) {
      for (final p in products) {
        if (!started.contains(visibilityKey(block.key, p))) {
          error(block.key, p, AnswerErrorCode.required);
        }
      }
    }
    for (final q in block.questions) {
      for (var i = 0; i < answers.length; i++) {
        final o = outcomes[i];
        if (!identical(o.question, q)) continue;
        final product = answers[i].product;
        switch (o.kind) {
          case _Kind.unknownProduct:
            error(q.key, product, AnswerErrorCode.unknownProduct);
          case _Kind.duplicate:
            error(q.key, product, AnswerErrorCode.duplicate);
          case _Kind.answer when o.code != null:
            error(q.key, product, o.code!);
          default:
        }
      }
      if (!q.required) continue;
      for (final p in products) {
        final at = visibilityKey(q.key, p);
        if (started.contains(visibilityKey(block.key, p)) &&
            visible[at] == true &&
            !answered.contains(at)) {
          error(q.key, p, AnswerErrorCode.required);
        }
      }
    }
  }

  for (var i = 0; i < answers.length; i++) {
    if (outcomes[i].kind == _Kind.unknownKey) {
      error(answers[i].key, answers[i].product, AnswerErrorCode.unknownKey);
    }
  }
  return errors;
}

/// [answers] without those to hidden questions, in their order (RFC-2 «Валидация», step 2): the
/// device sends them and the server stores them.
List<Answer> withoutHidden(
  Template template,
  List<Answer> answers, [
  AnswerContext context = const AnswerContext(),
]) {
  final outcomes = _check(template, answers, context).outcomes;
  return [
    for (var i = 0; i < answers.length; i++)
      if (outcomes[i].kind != _Kind.hidden) answers[i],
  ];
}
