// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

@JsonEnum()
enum OrderRejectedCode {
  @JsonValue('delivery_date_not_future')
  deliveryDateNotFuture('delivery_date_not_future'),
  @JsonValue('delivery_date_closed')
  deliveryDateClosed('delivery_date_closed'),
  @JsonValue('contract_inactive')
  contractInactive('contract_inactive'),
  @JsonValue('no_price')
  noPrice('no_price'),
  @JsonValue('validation')
  validation('validation'),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const OrderRejectedCode(this.json);

  factory OrderRejectedCode.fromJson(String json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final String? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<OrderRejectedCode> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
