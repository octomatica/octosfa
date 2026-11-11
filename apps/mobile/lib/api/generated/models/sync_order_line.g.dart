// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_order_line.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOrderLine _$SyncOrderLineFromJson(Map<String, dynamic> json) =>
    SyncOrderLine(
      productId: json['product_id'] as String,
      quantity: (json['quantity'] as num).toInt(),
      priceListId: json['price_list_id'] as String,
      discountPercent: json['discount_percent'] as String?,
      unitPrice: json['unit_price'] as String,
      discountedUnitPrice: json['discounted_unit_price'] as String,
      lineSum: json['line_sum'] as String,
      vatRate: json['vat_rate'] as String,
      vat: json['vat'] as String,
      weightKg: json['weight_kg'] as String,
    );

Map<String, dynamic> _$SyncOrderLineToJson(SyncOrderLine instance) =>
    <String, dynamic>{
      'product_id': instance.productId,
      'quantity': instance.quantity,
      'price_list_id': instance.priceListId,
      'discount_percent': instance.discountPercent,
      'unit_price': instance.unitPrice,
      'discounted_unit_price': instance.discountedUnitPrice,
      'line_sum': instance.lineSum,
      'vat_rate': instance.vatRate,
      'vat': instance.vat,
      'weight_kg': instance.weightKg,
    };
