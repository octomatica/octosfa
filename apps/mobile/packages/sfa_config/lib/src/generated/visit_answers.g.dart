// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/visit-answers.schema.json.
// Regenerate: fvm dart run tool/generate.dart (in packages/sfa_config).

// ignore_for_file: unused_element

/// Answers of a visit and the errors of their validation (RFC-2 «Валидация», ADR-0016, ADR-0017). The mobile API uses Answer and AnswerError as they are.
final class VisitAnswers {
  const VisitAnswers({required this.answers});

  factory VisitAnswers.fromJson(Map<String, Object?> json) => VisitAnswers(
    answers: _list(json['answers'], 'answers').indexed
        .map((e) => Answer.fromJson(_map(e.$2, 'answers[${e.$1}]')))
        .toList(),
  );

  final List<Answer> answers;

  Map<String, Object?> toJson() => {
    'answers': [for (final e in answers) e.toJson()],
  };
}

/// One answer: the question key, the SKU of a per_product block, the value in the format of the question type (RFC-2). A missing product and null mean the same: no SKU.
final class Answer {
  const Answer({required this.key, this.product, this.value});

  factory Answer.fromJson(Map<String, Object?> json) => Answer(
    key: _as<String>(json['key'], 'key'),
    product: json['product'] == null
        ? null
        : _as<String>(json['product'], 'product'),
    value: json['value'],
  );

  final String key;

  final String? product;

  /// Any JSON value; its format is checked by the validator, not by this schema.
  final Object? value;

  Map<String, Object?> toJson() => {
    'key': key,
    'product': ?product,
    'value': ?value,
  };
}

/// One violation found by the answer validator (ADR-0016, ADR-0025).
final class AnswerError {
  const AnswerError({required this.key, this.product, required this.code});

  factory AnswerError.fromJson(Map<String, Object?> json) => AnswerError(
    key: _as<String>(json['key'], 'key'),
    product: json['product'] == null
        ? null
        : _as<String>(json['product'], 'product'),
    code: AnswerErrorCode.fromJson(_as<String>(json['code'], 'code')),
  );

  /// Key of the question, or of the block for a required block that is not started (for a per_product block, with the SKU).
  final String key;

  final String? product;

  final AnswerErrorCode code;

  Map<String, Object?> toJson() => {
    'key': key,
    'product': ?product,
    'code': code.toJson(),
  };
}

/// Codes of ADR-0016 and ADR-0025. Codes are only ever added, never renamed or removed.
enum AnswerErrorCode {
  required('required'),
  invalidValue('invalid_value'),
  tooFew('too_few'),
  tooMany('too_many'),
  unknownKey('unknown_key'),
  unknownProduct('unknown_product'),
  duplicate('duplicate'),
  tooSmall('too_small'),
  tooLarge('too_large'),
  tooLong('too_long'),
  invalidRange('invalid_range'),
  periodTooLong('period_too_long');

  const AnswerErrorCode(this.json);

  factory AnswerErrorCode.fromJson(String value) => values.firstWhere(
    (e) => e.json == value,
    orElse: () =>
        throw FormatException('AnswerErrorCode: unknown value $value'),
  );

  final String json;

  String toJson() => json;
}

T _as<T>(Object? value, String path) {
  if (value is T) return value;
  throw FormatException('$path: expected $T, got ${value.runtimeType}');
}

// JSON does not tell 150 from 150.0, and the server accepts both, so a whole double is an int.
int _int(Object? value, String path) {
  if (value is double && value.isFinite && value == value.truncateToDouble()) {
    return value.toInt();
  }
  return _as<int>(value, path);
}

Map<String, Object?> _map(Object? value, String path) =>
    _as<Map<String, Object?>>(value, path);

List<Object?> _list(Object? value, String path) =>
    _as<List<Object?>>(value, path);

Object _literal(Object? value, String path) {
  if (value is String || value is num || value is bool) return value!;
  if (value is List &&
      value.every((e) => e is String || e is num || e is bool)) {
    return List<Object>.unmodifiable(value.cast<Object>());
  }
  throw FormatException(
    '$path: expected a string, number, boolean or a list of them',
  );
}
