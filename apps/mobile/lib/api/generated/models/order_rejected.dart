// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'order_field_error.dart';
import 'order_rejected_code.dart';

part 'order_rejected.g.dart';

@JsonSerializable()
class OrderRejected {
  const OrderRejected({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
    required this.errors,
  });

  factory OrderRejected.fromJson(Map<String, Object?> json) =>
      _$OrderRejectedFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final OrderRejectedCode code;
  final List<OrderFieldError> errors;

  Map<String, Object?> toJson() => _$OrderRejectedToJson(this);
}
