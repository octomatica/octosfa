// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'answer_input.g.dart';

/// One answer: the question key, the SKU of a per_product block, the value in the format of the question type (RFC-2). A missing product and null mean the same: no SKU.
@JsonSerializable()
class AnswerInput {
  const AnswerInput({required this.key, this.product, this.value});

  factory AnswerInput.fromJson(Map<String, Object?> json) =>
      _$AnswerInputFromJson(json);

  final String key;
  final String? product;

  /// Any JSON value; its format is checked by the validator, not by this schema.
  final dynamic value;

  Map<String, Object?> toJson() => _$AnswerInputToJson(this);
}
