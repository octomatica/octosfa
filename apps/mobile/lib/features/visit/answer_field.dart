import 'package:flutter/material.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../../ui/widgets/choice_chips.dart';
import '../../ui/widgets/date_fields.dart';
import '../../ui/widgets/number_field.dart';
import '../../ui/widgets/text_answer_field.dart';
import '../../ui/widgets/yes_no_toggle.dart';

/// The field of a question by its type (RFC-4 «Поля по типам вопросов»), except `photo`, which
/// the block screen builds with the camera. [value] is the JSON answer; [onChanged] gets the new
/// one, null when the field is cleared.
Widget answerField({
  required Question question,
  required Object? value,
  required String currency,
  required String visitDate,
  required ValueChanged<Object?> onChanged,
}) => switch (question) {
  BooleanQuestion() => YesNoToggle(
    value: value is bool ? value : null,
    onChanged: onChanged,
  ),
  NumberQuestion(:final integer, :final min, :final max, :final unit) =>
    NumberField(
      value: value is num ? value : null,
      integer: integer,
      min: min,
      max: max,
      unit: unit,
      onChanged: onChanged,
    ),
  MoneyQuestion(:final min) => MoneyField(
    value: value is String ? value : null,
    currency: currency,
    negative: min == null || min.startsWith('-'),
    onChanged: onChanged,
  ),
  TextQuestion(:final multiline, :final maxLength) => TextAnswerField(
    value: value is String ? value : null,
    multiline: multiline,
    maxLength: maxLength,
    onChanged: onChanged,
  ),
  SelectQuestion(:final options) => ChoiceChips(
    options: _options(options),
    selected: [if (value is String) value],
    onChanged: (keys) => onChanged(keys.isEmpty ? null : keys.single),
  ),
  MultiselectQuestion(:final options) => ChoiceChips(
    options: _options(options),
    multiple: true,
    selected: [
      if (value is List)
        for (final k in value)
          if (k is String) k,
    ],
    onChanged: (keys) => onChanged(keys.isEmpty ? null : keys),
  ),
  DateQuestion(:final min, :final max) => () {
    final (first, last, initial) = _range(min, max, visitDate);
    return DateField(
      value: value is String ? value : null,
      first: first,
      last: last,
      initial: initial,
      onChanged: onChanged,
    );
  }(),
  DaterangeQuestion(:final min, :final max) => () {
    final (first, last, initial) = _range(min, max, visitDate);
    final period = value is Map ? value : null;
    return DateRangeField(
      from: period?['from'] is String ? period!['from'] as String : null,
      to: period?['to'] is String ? period!['to'] as String : null,
      first: first,
      last: last,
      initial: initial,
      onChanged: (p) =>
          onChanged(p == null ? null : {'from': p.from, 'to': p.to}),
    );
  }(),
  PhotoQuestion() => throw ArgumentError('photo answers have their own slots'),
};

List<ChoiceOption> _options(List<Option> options) => [
  for (final o in options) (key: o.key, label: o.label),
];

/// Picker bounds of a date question: its `min`/`max` from the visit date, else ten years around
/// it; the picker opens on the visit date.
(DateTime, DateTime, DateTime) _range(
  String? min,
  String? max,
  String visitDate,
) {
  final visit = DateTime.parse(visitDate);
  DateTime bound(String? b, int years) {
    if (b == null) return DateTime(visit.year + years, visit.month, visit.day);
    try {
      return DateTime.parse(dateBound(b, visitDate));
    } on ArgumentError {
      return DateTime(visit.year + years, visit.month, visit.day);
    }
  }

  final first = bound(min, -10);
  final last = bound(max, 10);
  return last.isBefore(first) ? (first, first, first) : (first, last, visit);
}
