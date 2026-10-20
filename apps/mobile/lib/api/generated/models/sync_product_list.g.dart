// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_product_list.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncProductList _$SyncProductListFromJson(Map<String, dynamic> json) =>
    SyncProductList(
      id: json['id'] as String,
      key: json['key'] as String,
      name: json['name'] as String,
      kind: SyncProductListKind.fromJson(json['kind'] as String),
      active: json['active'] as bool,
      productIds: (json['product_ids'] as List<dynamic>)
          .map((e) => e as String)
          .toList(),
    );

Map<String, dynamic> _$SyncProductListToJson(SyncProductList instance) =>
    <String, dynamic>{
      'id': instance.id,
      'key': instance.key,
      'name': instance.name,
      'kind': _$SyncProductListKindEnumMap[instance.kind]!,
      'active': instance.active,
      'product_ids': instance.productIds,
    };

const _$SyncProductListKindEnumMap = {
  SyncProductListKind.valueStatic: 'static',
  SyncProductListKind.matrix: 'matrix',
  SyncProductListKind.$unknown: r'$unknown',
};
