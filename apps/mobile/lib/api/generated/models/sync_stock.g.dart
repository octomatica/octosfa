// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_stock.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncStock _$SyncStockFromJson(Map<String, dynamic> json) => SyncStock(
  id: json['id'] as String,
  warehouseId: json['warehouse_id'] as String,
  productId: json['product_id'] as String,
  quantity: (json['quantity'] as num).toInt(),
  updatedAt: DateTime.parse(json['updated_at'] as String),
  active: json['active'] as bool,
);

Map<String, dynamic> _$SyncStockToJson(SyncStock instance) => <String, dynamic>{
  'id': instance.id,
  'warehouse_id': instance.warehouseId,
  'product_id': instance.productId,
  'quantity': instance.quantity,
  'updated_at': instance.updatedAt.toIso8601String(),
  'active': instance.active,
};
