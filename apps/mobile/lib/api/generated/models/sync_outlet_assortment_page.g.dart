// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_outlet_assortment_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOutletAssortmentPage _$SyncOutletAssortmentPageFromJson(
  Map<String, dynamic> json,
) => SyncOutletAssortmentPage(
  records: (json['records'] as List<dynamic>)
      .map((e) => SyncOutletAssortment.fromJson(e as Map<String, dynamic>))
      .toList(),
  nextCursor: json['next_cursor'] as String?,
  hasMore: json['has_more'] as bool,
  scopeChanged: json['scope_changed'] as bool,
);

Map<String, dynamic> _$SyncOutletAssortmentPageToJson(
  SyncOutletAssortmentPage instance,
) => <String, dynamic>{
  'records': instance.records,
  'next_cursor': instance.nextCursor,
  'has_more': instance.hasMore,
  'scope_changed': instance.scopeChanged,
};
