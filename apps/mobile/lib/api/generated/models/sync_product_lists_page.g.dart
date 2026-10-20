// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_product_lists_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncProductListsPage _$SyncProductListsPageFromJson(
  Map<String, dynamic> json,
) => SyncProductListsPage(
  records: (json['records'] as List<dynamic>)
      .map((e) => SyncProductList.fromJson(e as Map<String, dynamic>))
      .toList(),
  nextCursor: json['next_cursor'] as String?,
  hasMore: json['has_more'] as bool,
  scopeChanged: json['scope_changed'] as bool,
);

Map<String, dynamic> _$SyncProductListsPageToJson(
  SyncProductListsPage instance,
) => <String, dynamic>{
  'records': instance.records,
  'next_cursor': instance.nextCursor,
  'has_more': instance.hasMore,
  'scope_changed': instance.scopeChanged,
};
