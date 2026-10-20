// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_outlet_assortment.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOutletAssortment _$SyncOutletAssortmentFromJson(
  Map<String, dynamic> json,
) => SyncOutletAssortment(
  id: json['id'] as String,
  listId: json['list_id'] as String,
  outletId: json['outlet_id'] as String,
  productId: json['product_id'] as String,
  active: json['active'] as bool,
);

Map<String, dynamic> _$SyncOutletAssortmentToJson(
  SyncOutletAssortment instance,
) => <String, dynamic>{
  'id': instance.id,
  'list_id': instance.listId,
  'outlet_id': instance.outletId,
  'product_id': instance.productId,
  'active': instance.active,
};
