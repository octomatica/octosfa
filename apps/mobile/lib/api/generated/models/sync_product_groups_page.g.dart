// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_product_groups_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncProductGroupsPage _$SyncProductGroupsPageFromJson(
  Map<String, dynamic> json,
) => SyncProductGroupsPage(
  records: (json['records'] as List<dynamic>)
      .map((e) => SyncProductGroup.fromJson(e as Map<String, dynamic>))
      .toList(),
  nextCursor: json['next_cursor'] as String?,
  hasMore: json['has_more'] as bool,
  scopeChanged: json['scope_changed'] as bool,
);

Map<String, dynamic> _$SyncProductGroupsPageToJson(
  SyncProductGroupsPage instance,
) => <String, dynamic>{
  'records': instance.records,
  'next_cursor': instance.nextCursor,
  'has_more': instance.hasMore,
  'scope_changed': instance.scopeChanged,
};
