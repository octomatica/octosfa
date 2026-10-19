import 'package:sfa_config/sfa_config.dart' hide Duration;

/// What is wrong with an answer, in plain words: [code] of the validator for [question] (null —
/// its block). Relative date bounds are shown as dates counted from [visitDate].
String errorText(
  Question? question,
  AnswerErrorCode code, {
  String? visitDate,
}) {
  String date(String bound) {
    try {
      return dateBound(bound, visitDate);
    } on ArgumentError {
      return bound;
    }
  }

  final q = question;
  return switch (code) {
    AnswerErrorCode.required when q == null => 'The block is not started',
    AnswerErrorCode.required when q is PhotoQuestion => 'Take a photo',
    AnswerErrorCode.required => 'Not answered',
    AnswerErrorCode.tooFew when q is PhotoQuestion =>
      'Take at least ${q.minCount} photos',
    AnswerErrorCode.tooMany when q is PhotoQuestion =>
      'Too many photos: remove some',
    AnswerErrorCode.tooFew when q is MultiselectQuestion =>
      'Choose at least ${q.minSelected}',
    AnswerErrorCode.tooMany when q is MultiselectQuestion =>
      'Choose at most ${q.maxSelected}',
    AnswerErrorCode.tooSmall => switch (q) {
      NumberQuestion(:final min?) => 'Must be at least ${_number(min)}',
      MoneyQuestion(:final min?) => 'Must be at least $min',
      DateQuestion(:final min?) ||
      DaterangeQuestion(:final min?) => 'Must be on or after ${date(min)}',
      _ => 'Too small',
    },
    AnswerErrorCode.tooLarge => switch (q) {
      NumberQuestion(:final max?) => 'Must be at most ${_number(max)}',
      MoneyQuestion(:final max?) => 'Must be at most $max',
      DateQuestion(:final max?) ||
      DaterangeQuestion(:final max?) => 'Must be on or before ${date(max)}',
      _ => 'Too large',
    },
    AnswerErrorCode.tooLong when q is TextQuestion =>
      'At most ${q.maxLength} characters',
    AnswerErrorCode.invalidRange => 'The start is after the end',
    AnswerErrorCode.periodTooLong when q is DaterangeQuestion =>
      'At most ${q.maxDays} days',
    AnswerErrorCode.invalidValue when q is NumberQuestion && q.integer =>
      'Enter a whole number',
    _ => 'Check the answer',
  };
}

/// A bound as the worker typed it: `5`, not `5.0`.
String _number(num n) =>
    n is double && n % 1 == 0 && n.abs() < 1e15 ? '${n.toInt()}' : '$n';
