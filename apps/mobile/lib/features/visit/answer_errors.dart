import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../../l10n/language.dart';

/// What is wrong with an answer, in plain words: [code] of the validator for [question] (null —
/// its block), in the language of [l10n]. The validator reports a count only with its bound set.
/// Relative date bounds are shown as dates counted from [visitDate].
String errorText(
  Question? question,
  AnswerErrorCode code,
  AppLocalizations l10n, {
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
    AnswerErrorCode.required when q == null => l10n.answerBlockNotStarted,
    AnswerErrorCode.required when q is PhotoQuestion => l10n.answerTakePhoto,
    AnswerErrorCode.required => l10n.answerRequired,
    AnswerErrorCode.tooFew when q is PhotoQuestion => l10n.answerPhotosTooFew(
      q.minCount ?? 1,
    ),
    AnswerErrorCode.tooMany when q is PhotoQuestion => l10n.answerPhotosTooMany,
    AnswerErrorCode.tooFew when q is MultiselectQuestion =>
      l10n.answerChooseAtLeast(q.minSelected ?? 1),
    AnswerErrorCode.tooMany when q is MultiselectQuestion =>
      l10n.answerChooseAtMost(q.maxSelected ?? 0),
    AnswerErrorCode.tooSmall => switch (q) {
      NumberQuestion(:final min?) => l10n.answerAtLeast(_number(min)),
      MoneyQuestion(:final min?) => l10n.answerAtLeast(min),
      DateQuestion(:final min?) ||
      DaterangeQuestion(:final min?) => l10n.answerOnOrAfter(date(min)),
      _ => l10n.answerTooSmall,
    },
    AnswerErrorCode.tooLarge => switch (q) {
      NumberQuestion(:final max?) => l10n.answerAtMost(_number(max)),
      MoneyQuestion(:final max?) => l10n.answerAtMost(max),
      DateQuestion(:final max?) ||
      DaterangeQuestion(:final max?) => l10n.answerOnOrBefore(date(max)),
      _ => l10n.answerTooLarge,
    },
    AnswerErrorCode.tooLong when q is TextQuestion => l10n.answerTooLong(
      q.maxLength ?? 0,
    ),
    AnswerErrorCode.invalidRange => l10n.answerInvalidRange,
    AnswerErrorCode.periodTooLong when q is DaterangeQuestion =>
      l10n.answerPeriodTooLong(q.maxDays ?? 0),
    AnswerErrorCode.invalidValue when q is NumberQuestion && q.integer =>
      l10n.answerWholeNumber,
    _ => l10n.answerCheck,
  };
}

/// A bound as the worker typed it: `5`, not `5.0`.
String _number(num n) =>
    n is double && n % 1 == 0 && n.abs() < 1e15 ? '${n.toInt()}' : '$n';
