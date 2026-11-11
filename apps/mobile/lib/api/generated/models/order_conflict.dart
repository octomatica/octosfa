// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'order_conflict_code.dart';

part 'order_conflict.g.dart';

@JsonSerializable()
class OrderConflict {
  const OrderConflict({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
  });

  factory OrderConflict.fromJson(Map<String, Object?> json) =>
      _$OrderConflictFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final OrderConflictCode code;

  Map<String, Object?> toJson() => _$OrderConflictToJson(this);
}
