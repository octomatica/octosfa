// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_orders_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOrdersPage _$SyncOrdersPageFromJson(Map<String, dynamic> json) =>
    SyncOrdersPage(
      records: (json['records'] as List<dynamic>)
          .map((e) => SyncOrder.fromJson(e as Map<String, dynamic>))
          .toList(),
      nextCursor: json['next_cursor'] as String?,
      hasMore: json['has_more'] as bool,
      scopeChanged: json['scope_changed'] as bool,
    );

Map<String, dynamic> _$SyncOrdersPageToJson(SyncOrdersPage instance) =>
    <String, dynamic>{
      'records': instance.records,
      'next_cursor': instance.nextCursor,
      'has_more': instance.hasMore,
      'scope_changed': instance.scopeChanged,
    };
