// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_plans_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPlansPage _$SyncPlansPageFromJson(Map<String, dynamic> json) =>
    SyncPlansPage(
      records: (json['records'] as List<dynamic>)
          .map((e) => SyncPlannedVisit.fromJson(e as Map<String, dynamic>))
          .toList(),
      nextCursor: json['next_cursor'] as String?,
      hasMore: json['has_more'] as bool,
      scopeChanged: json['scope_changed'] as bool,
    );

Map<String, dynamic> _$SyncPlansPageToJson(SyncPlansPage instance) =>
    <String, dynamic>{
      'records': instance.records,
      'next_cursor': instance.nextCursor,
      'has_more': instance.hasMore,
      'scope_changed': instance.scopeChanged,
    };
