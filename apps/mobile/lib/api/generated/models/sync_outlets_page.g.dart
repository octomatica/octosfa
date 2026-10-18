// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_outlets_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOutletsPage _$SyncOutletsPageFromJson(Map<String, dynamic> json) =>
    SyncOutletsPage(
      records: (json['records'] as List<dynamic>)
          .map((e) => SyncOutlet.fromJson(e as Map<String, dynamic>))
          .toList(),
      nextCursor: json['next_cursor'] as String?,
      hasMore: json['has_more'] as bool,
      scopeChanged: json['scope_changed'] as bool,
    );

Map<String, dynamic> _$SyncOutletsPageToJson(SyncOutletsPage instance) =>
    <String, dynamic>{
      'records': instance.records,
      'next_cursor': instance.nextCursor,
      'has_more': instance.hasMore,
      'scope_changed': instance.scopeChanged,
    };
