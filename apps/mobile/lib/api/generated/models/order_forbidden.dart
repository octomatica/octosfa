// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'order_forbidden_code.dart';

part 'order_forbidden.g.dart';

@JsonSerializable()
class OrderForbidden {
  const OrderForbidden({
    required this.statusCode,
    required this.error,
    required this.message,
    this.code,
  });

  factory OrderForbidden.fromJson(Map<String, Object?> json) =>
      _$OrderForbiddenFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final OrderForbiddenCode? code;

  Map<String, Object?> toJson() => _$OrderForbiddenToJson(this);
}
