// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_order_line.g.dart';

@JsonSerializable()
class SyncOrderLine {
  const SyncOrderLine({
    required this.productId,
    required this.quantity,
    required this.priceListId,
    required this.discountPercent,
    required this.unitPrice,
    required this.discountedUnitPrice,
    required this.lineSum,
    required this.vatRate,
    required this.vat,
    required this.weightKg,
  });

  factory SyncOrderLine.fromJson(Map<String, Object?> json) =>
      _$SyncOrderLineFromJson(json);

  @JsonKey(name: 'product_id')
  final String productId;
  final int quantity;
  @JsonKey(name: 'price_list_id')
  final String priceListId;
  @JsonKey(name: 'discount_percent')
  final String? discountPercent;
  @JsonKey(name: 'unit_price')
  final String unitPrice;
  @JsonKey(name: 'discounted_unit_price')
  final String discountedUnitPrice;
  @JsonKey(name: 'line_sum')
  final String lineSum;
  @JsonKey(name: 'vat_rate')
  final String vatRate;
  final String vat;
  @JsonKey(name: 'weight_kg')
  final String weightKg;

  Map<String, Object?> toJson() => _$SyncOrderLineToJson(this);
}
