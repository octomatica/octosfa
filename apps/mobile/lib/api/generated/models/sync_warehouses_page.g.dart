// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_warehouses_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncWarehousesPage _$SyncWarehousesPageFromJson(Map<String, dynamic> json) =>
    SyncWarehousesPage(
      records: (json['records'] as List<dynamic>)
          .map((e) => SyncWarehouse.fromJson(e as Map<String, dynamic>))
          .toList(),
      nextCursor: json['next_cursor'] as String?,
      hasMore: json['has_more'] as bool,
      scopeChanged: json['scope_changed'] as bool,
    );

Map<String, dynamic> _$SyncWarehousesPageToJson(SyncWarehousesPage instance) =>
    <String, dynamic>{
      'records': instance.records,
      'next_cursor': instance.nextCursor,
      'has_more': instance.hasMore,
      'scope_changed': instance.scopeChanged,
    };
