// Answer validation (RFC-2 «Валидация», steps 3–5; ADR-0016). @sfa/config implements the same
// algorithm; both run the shared fixtures in contracts/fixtures/answers/.
import 'generated/visit_answers.g.dart';
import 'generated/visit_config.g.dart';

// [Answer], [AnswerError] and [AnswerErrorCode] are generated from
// contracts/visit-answers.schema.json, the schema of the mobile API too (ADR-0017).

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

// An answer starts a block unless it names a product or is an empty photo list.
bool _started(Block block, Map<String, List<Answer>> byKey) =>
    block.questions.any(
      (q) => (byKey[q.key] ?? const []).any(
        (a) => a.product == null && !_isEmptyPhotoList(q, a.value),
      ),
    );

/// Whether [answers] start [block], by the rule of [validateAnswers]: a started block needs its
/// required questions, a block that is not started needs nothing unless it is required.
bool isBlockStarted(Block block, List<Answer> answers) {
  final byKey = <String, List<Answer>>{};
  for (final a in answers) {
    (byKey[a.key] ??= []).add(a);
  }
  return _started(block, byKey);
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

    final started = _started(block, byKey);
    if (!started && block.required) {
      errors.add(AnswerError(key: block.key, code: AnswerErrorCode.required));
    }

    for (final q in block.questions) {
      var answered = false;
      for (final a in byKey[q.key] ?? const <Answer>[]) {
        if (a.product != null) {
          errors.add(
            AnswerError(
              key: q.key,
              code: AnswerErrorCode.unknownProduct,
              product: a.product,
            ),
          );
        } else if (_isEmptyPhotoList(q, a.value)) {
          // No answer: it neither counts nor takes the place of a later answer.
        } else if (answered) {
          errors.add(AnswerError(key: q.key, code: AnswerErrorCode.duplicate));
        } else {
          answered = true;
          final code = _valueError(q, a.value);
          if (code != null) errors.add(AnswerError(key: q.key, code: code));
        }
      }
      if (started && !answered && q.required) {
        errors.add(AnswerError(key: q.key, code: AnswerErrorCode.required));
      }
    }
  }

  for (final a in answers) {
    if (!known.contains(a.key)) {
      errors.add(
        AnswerError(
          key: a.key,
          code: AnswerErrorCode.unknownKey,
          product: a.product,
        ),
      );
    }
  }
  return errors;
}
