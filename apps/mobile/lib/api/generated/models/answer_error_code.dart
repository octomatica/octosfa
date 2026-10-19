// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

/// Codes of ADR-0016 and ADR-0025. Codes are only ever added, never renamed or removed.
@JsonEnum()
enum AnswerErrorCode {
  /// The name has been replaced because it contains a keyword. Original name: `required`.
  @JsonValue('required')
  valueRequired('required'),
  @JsonValue('invalid_value')
  invalidValue('invalid_value'),
  @JsonValue('too_few')
  tooFew('too_few'),
  @JsonValue('too_many')
  tooMany('too_many'),
  @JsonValue('unknown_key')
  unknownKey('unknown_key'),
  @JsonValue('unknown_product')
  unknownProduct('unknown_product'),
  @JsonValue('duplicate')
  duplicate('duplicate'),
  @JsonValue('too_small')
  tooSmall('too_small'),
  @JsonValue('too_large')
  tooLarge('too_large'),
  @JsonValue('too_long')
  tooLong('too_long'),
  @JsonValue('invalid_range')
  invalidRange('invalid_range'),
  @JsonValue('period_too_long')
  periodTooLong('period_too_long'),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const AnswerErrorCode(this.json);

  factory AnswerErrorCode.fromJson(String json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final String? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<AnswerErrorCode> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
