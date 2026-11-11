// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_prices_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPricesPage _$SyncPricesPageFromJson(Map<String, dynamic> json) =>
    SyncPricesPage(
      records: (json['records'] as List<dynamic>)
          .map((e) => SyncPrice.fromJson(e as Map<String, dynamic>))
          .toList(),
      nextCursor: json['next_cursor'] as String?,
      hasMore: json['has_more'] as bool,
      scopeChanged: json['scope_changed'] as bool,
    );

Map<String, dynamic> _$SyncPricesPageToJson(SyncPricesPage instance) =>
    <String, dynamic>{
      'records': instance.records,
      'next_cursor': instance.nextCursor,
      'has_more': instance.hasMore,
      'scope_changed': instance.scopeChanged,
    };
