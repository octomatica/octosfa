// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_products_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncProductsPage _$SyncProductsPageFromJson(Map<String, dynamic> json) =>
    SyncProductsPage(
      records: (json['records'] as List<dynamic>)
          .map((e) => SyncProduct.fromJson(e as Map<String, dynamic>))
          .toList(),
      nextCursor: json['next_cursor'] as String?,
      hasMore: json['has_more'] as bool,
      scopeChanged: json['scope_changed'] as bool,
    );

Map<String, dynamic> _$SyncProductsPageToJson(SyncProductsPage instance) =>
    <String, dynamic>{
      'records': instance.records,
      'next_cursor': instance.nextCursor,
      'has_more': instance.hasMore,
      'scope_changed': instance.scopeChanged,
    };
