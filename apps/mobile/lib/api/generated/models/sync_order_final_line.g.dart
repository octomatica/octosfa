// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_order_final_line.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOrderFinalLine _$SyncOrderFinalLineFromJson(Map<String, dynamic> json) =>
    SyncOrderFinalLine(
      productId: json['product_id'] as String,
      quantity: (json['quantity'] as num).toInt(),
      discountPercent: json['discount_percent'] as String?,
      unitPrice: json['unit_price'] as String,
      lineSum: json['line_sum'] as String,
      vat: json['vat'] as String,
      weightKg: json['weight_kg'] as String,
    );

Map<String, dynamic> _$SyncOrderFinalLineToJson(SyncOrderFinalLine instance) =>
    <String, dynamic>{
      'product_id': instance.productId,
      'quantity': instance.quantity,
      'discount_percent': instance.discountPercent,
      'unit_price': instance.unitPrice,
      'line_sum': instance.lineSum,
      'vat': instance.vat,
      'weight_kg': instance.weightKg,
    };
