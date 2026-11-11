// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_order_final_line.g.dart';

@JsonSerializable()
class SyncOrderFinalLine {
  const SyncOrderFinalLine({
    required this.productId,
    required this.quantity,
    required this.discountPercent,
    required this.unitPrice,
    required this.lineSum,
    required this.vat,
    required this.weightKg,
  });

  factory SyncOrderFinalLine.fromJson(Map<String, Object?> json) =>
      _$SyncOrderFinalLineFromJson(json);

  @JsonKey(name: 'product_id')
  final String productId;
  final int quantity;
  @JsonKey(name: 'discount_percent')
  final String? discountPercent;
  @JsonKey(name: 'unit_price')
  final String unitPrice;
  @JsonKey(name: 'line_sum')
  final String lineSum;
  final String vat;
  @JsonKey(name: 'weight_kg')
  final String weightKg;

  Map<String, Object?> toJson() => _$SyncOrderFinalLineToJson(this);
}
