// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_warehouse.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncWarehouse _$SyncWarehouseFromJson(Map<String, dynamic> json) =>
    SyncWarehouse(
      id: json['id'] as String,
      name: json['name'] as String,
      active: json['active'] as bool,
    );

Map<String, dynamic> _$SyncWarehouseToJson(SyncWarehouse instance) =>
    <String, dynamic>{
      'id': instance.id,
      'name': instance.name,
      'active': instance.active,
    };
