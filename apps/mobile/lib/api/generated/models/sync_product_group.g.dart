// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_product_group.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncProductGroup _$SyncProductGroupFromJson(Map<String, dynamic> json) =>
    SyncProductGroup(
      id: json['id'] as String,
      name: json['name'] as String,
      parentId: json['parent_id'] as String?,
      sortIndex: (json['sort_index'] as num?)?.toInt(),
      active: json['active'] as bool,
      productIds: (json['product_ids'] as List<dynamic>)
          .map((e) => e as String)
          .toList(),
    );

Map<String, dynamic> _$SyncProductGroupToJson(SyncProductGroup instance) =>
    <String, dynamic>{
      'id': instance.id,
      'name': instance.name,
      'parent_id': instance.parentId,
      'sort_index': instance.sortIndex,
      'active': instance.active,
      'product_ids': instance.productIds,
    };
