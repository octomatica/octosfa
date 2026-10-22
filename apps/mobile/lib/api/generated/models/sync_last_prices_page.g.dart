// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_last_prices_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncLastPricesPage _$SyncLastPricesPageFromJson(Map<String, dynamic> json) =>
    SyncLastPricesPage(
      records: (json['records'] as List<dynamic>)
          .map((e) => SyncLastPrice.fromJson(e as Map<String, dynamic>))
          .toList(),
      nextCursor: json['next_cursor'] as String?,
      hasMore: json['has_more'] as bool,
      scopeChanged: json['scope_changed'] as bool,
    );

Map<String, dynamic> _$SyncLastPricesPageToJson(SyncLastPricesPage instance) =>
    <String, dynamic>{
      'records': instance.records,
      'next_cursor': instance.nextCursor,
      'has_more': instance.hasMore,
      'scope_changed': instance.scopeChanged,
    };
