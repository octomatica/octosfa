// Answer validation (RFC-2 «Валидация», steps 3–5; ADR-0016). @sfa/config implements the same
// algorithm; both run the shared fixtures in contracts/fixtures/answers/.
import 'generated/visit_config.g.dart';

/// One answer of a visit: the question [key], the SKU for per-product blocks, and the [value].
final class Answer {
  const Answer(this.key, {this.product, this.value});

  factory Answer.fromJson(Map<String, Object?> json) => Answer(
    json['key']! as String,
    product: json['product'] as String?,
    value: json['value'],
  );

  final String key;
  final String? product;
  final Object? value;
}

/// Error codes of ADR-0016. Codes are only ever added, never renamed.
enum AnswerErrorCode {
  required('required'),
  invalidValue('invalid_value'),
  tooFew('too_few'),
  tooMany('too_many'),
  unknownKey('unknown_key'),
  unknownProduct('unknown_product'),
  duplicate('duplicate');

  const AnswerErrorCode(this.json);

  final String json;
}

final class AnswerError {
  const AnswerError(this.key, this.code, {this.product});

  final String key;
  final String? product;
  final AnswerErrorCode code;

  Map<String, Object?> toJson() => {
    'key': key,
    'product': ?product,
    'code': code.json,
  };

  @override
  bool operator ==(Object other) =>
      other is AnswerError &&
      other.key == key &&
      other.product == product &&
      other.code == code;

  @override
  int get hashCode => Object.hash(key, product, code);

  @override
  String toString() => 'AnswerError(${toJson()})';
}

final _uuid = RegExp(
  r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  caseSensitive: false,
);

bool _isEmptyPhotoList(Question q, Object? value) =>
    q is PhotoQuestion && value is List && value.isEmpty;

AnswerErrorCode? _valueError(Question q, Object? value) => switch (q) {
  BooleanQuestion() => value is bool ? null : AnswerErrorCode.invalidValue,
  PhotoQuestion() => _photoError(q, value),
  _ => throw UnsupportedError('question type ${q.type} is not supported yet'),
};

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

void _assertSupported(Block block) {
  if (block.repeat is! RepeatSingle || block.visibleIf != null) {
    throw UnsupportedError(
      'block ${block.key}: per_product and visible_if are not supported yet',
    );
  }
  for (final q in block.questions) {
    if (q.visibleIf != null) {
      throw UnsupportedError(
        'question ${q.key}: visible_if is not supported yet',
      );
    }
  }
}

/// Errors in the answers to one template, ordered as in ADR-0016. Empty when the visit is valid.
List<AnswerError> validateAnswers(Template template, List<Answer> answers) {
  final byKey = <String, List<Answer>>{};
  for (final a in answers) {
    (byKey[a.key] ??= []).add(a);
  }

  final errors = <AnswerError>[];
  final known = <String>{};
  for (final block in template.blocks) {
    _assertSupported(block);
    known.addAll(block.questions.map((q) => q.key));

    // An answer starts a block unless it names a product or is an empty photo list.
    final started = block.questions.any(
      (q) => (byKey[q.key] ?? const []).any(
        (a) => a.product == null && !_isEmptyPhotoList(q, a.value),
      ),
    );
    if (!started && block.required) {
      errors.add(AnswerError(block.key, AnswerErrorCode.required));
    }

    for (final q in block.questions) {
      var answered = false;
      for (final a in byKey[q.key] ?? const <Answer>[]) {
        if (a.product != null) {
          errors.add(
            AnswerError(
              q.key,
              AnswerErrorCode.unknownProduct,
              product: a.product,
            ),
          );
        } else if (_isEmptyPhotoList(q, a.value)) {
          // No answer: it neither counts nor takes the place of a later answer.
        } else if (answered) {
          errors.add(AnswerError(q.key, AnswerErrorCode.duplicate));
        } else {
          answered = true;
          final code = _valueError(q, a.value);
          if (code != null) errors.add(AnswerError(q.key, code));
        }
      }
      if (started && !answered && q.required) {
        errors.add(AnswerError(q.key, AnswerErrorCode.required));
      }
    }
  }

  for (final a in answers) {
    if (!known.contains(a.key)) {
      errors.add(
        AnswerError(a.key, AnswerErrorCode.unknownKey, product: a.product),
      );
    }
  }
  return errors;
}
