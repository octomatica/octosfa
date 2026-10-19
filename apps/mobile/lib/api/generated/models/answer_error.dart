// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'answer_error_code.dart';

part 'answer_error.g.dart';

/// One violation found by the answer validator (ADR-0016, ADR-0025).
@JsonSerializable()
class AnswerError {
  const AnswerError({required this.key, required this.code, this.product});

  factory AnswerError.fromJson(Map<String, Object?> json) =>
      _$AnswerErrorFromJson(json);

  /// Key of the question, or of the block for a required block that is not started (for a per_product block, with the SKU).
  final String key;
  final String? product;

  /// Codes of ADR-0016 and ADR-0025. Codes are only ever added, never renamed or removed.
  final AnswerErrorCode code;

  Map<String, Object?> toJson() => _$AnswerErrorToJson(this);
}
