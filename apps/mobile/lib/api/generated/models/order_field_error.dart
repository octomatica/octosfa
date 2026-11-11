// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'order_field_error.g.dart';

@JsonSerializable()
class OrderFieldError {
  const OrderFieldError({
    required this.field,
    required this.line,
    required this.code,
  });

  factory OrderFieldError.fromJson(Map<String, Object?> json) =>
      _$OrderFieldErrorFromJson(json);

  final String field;
  final int? line;
  final String code;

  Map<String, Object?> toJson() => _$OrderFieldErrorToJson(this);
}
