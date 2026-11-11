// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_product.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncProduct _$SyncProductFromJson(Map<String, dynamic> json) => SyncProduct(
  id: json['id'] as String,
  externalCode: json['external_code'] as String,
  name: json['name'] as String,
  brand: json['brand'] as String?,
  category: json['category'] as String?,
  attributes: Map<String, String>.from(json['attributes'] as Map),
  weightKg: json['weight_kg'] as String,
  vatRate: json['vat_rate'] as String?,
  active: json['active'] as bool,
);

Map<String, dynamic> _$SyncProductToJson(SyncProduct instance) =>
    <String, dynamic>{
      'id': instance.id,
      'external_code': instance.externalCode,
      'name': instance.name,
      'brand': instance.brand,
      'category': instance.category,
      'attributes': instance.attributes,
      'weight_kg': instance.weightKg,
      'vat_rate': instance.vatRate,
      'active': instance.active,
    };
