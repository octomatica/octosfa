// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_tasks_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncTasksPage _$SyncTasksPageFromJson(Map<String, dynamic> json) =>
    SyncTasksPage(
      records: (json['records'] as List<dynamic>)
          .map((e) => SyncTask.fromJson(e as Map<String, dynamic>))
          .toList(),
      nextCursor: json['next_cursor'] as String?,
      hasMore: json['has_more'] as bool,
      scopeChanged: json['scope_changed'] as bool,
    );

Map<String, dynamic> _$SyncTasksPageToJson(SyncTasksPage instance) =>
    <String, dynamic>{
      'records': instance.records,
      'next_cursor': instance.nextCursor,
      'has_more': instance.hasMore,
      'scope_changed': instance.scopeChanged,
    };
