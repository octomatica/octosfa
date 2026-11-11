// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_stock_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncStockPage _$SyncStockPageFromJson(Map<String, dynamic> json) =>
    SyncStockPage(
      records: (json['records'] as List<dynamic>)
          .map((e) => SyncStock.fromJson(e as Map<String, dynamic>))
          .toList(),
      nextCursor: json['next_cursor'] as String?,
      hasMore: json['has_more'] as bool,
      scopeChanged: json['scope_changed'] as bool,
    );

Map<String, dynamic> _$SyncStockPageToJson(SyncStockPage instance) =>
    <String, dynamic>{
      'records': instance.records,
      'next_cursor': instance.nextCursor,
      'has_more': instance.hasMore,
      'scope_changed': instance.scopeChanged,
    };
