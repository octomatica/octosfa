// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_outlet_order_data_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOutletOrderDataPage _$SyncOutletOrderDataPageFromJson(
  Map<String, dynamic> json,
) => SyncOutletOrderDataPage(
  records: (json['records'] as List<dynamic>)
      .map((e) => SyncOutletOrderData.fromJson(e as Map<String, dynamic>))
      .toList(),
  nextCursor: json['next_cursor'] as String?,
  hasMore: json['has_more'] as bool,
  scopeChanged: json['scope_changed'] as bool,
);

Map<String, dynamic> _$SyncOutletOrderDataPageToJson(
  SyncOutletOrderDataPage instance,
) => <String, dynamic>{
  'records': instance.records,
  'next_cursor': instance.nextCursor,
  'has_more': instance.hasMore,
  'scope_changed': instance.scopeChanged,
};
