// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_team_page.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncTeamPage _$SyncTeamPageFromJson(Map<String, dynamic> json) => SyncTeamPage(
  records: (json['records'] as List<dynamic>)
      .map((e) => SyncTeamMember.fromJson(e as Map<String, dynamic>))
      .toList(),
  nextCursor: json['next_cursor'] as String?,
  hasMore: json['has_more'] as bool,
  scopeChanged: json['scope_changed'] as bool,
);

Map<String, dynamic> _$SyncTeamPageToJson(SyncTeamPage instance) =>
    <String, dynamic>{
      'records': instance.records,
      'next_cursor': instance.nextCursor,
      'has_more': instance.hasMore,
      'scope_changed': instance.scopeChanged,
    };
