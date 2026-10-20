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
      'active': instance.active,
    };
