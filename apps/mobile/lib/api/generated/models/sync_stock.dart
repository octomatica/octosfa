// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_stock.g.dart';

@JsonSerializable()
class SyncStock {
  const SyncStock({
    required this.id,
    required this.warehouseId,
    required this.productId,
    required this.quantity,
    required this.updatedAt,
    required this.active,
  });

  factory SyncStock.fromJson(Map<String, Object?> json) =>
      _$SyncStockFromJson(json);

  final String id;
  @JsonKey(name: 'warehouse_id')
  final String warehouseId;
  @JsonKey(name: 'product_id')
  final String productId;
  final int quantity;
  @JsonKey(name: 'updated_at')
  final DateTime updatedAt;
  final bool active;

  Map<String, Object?> toJson() => _$SyncStockToJson(this);
}
