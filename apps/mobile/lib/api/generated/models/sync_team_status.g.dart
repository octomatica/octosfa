// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_team_status.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncTeamStatus _$SyncTeamStatusFromJson(Map<String, dynamic> json) =>
    SyncTeamStatus(
      computedAt: DateTime.parse(json['computed_at'] as String),
      date: json['date'] as String,
      members: (json['members'] as List<dynamic>)
          .map((e) => SyncTeamMemberStatus.fromJson(e as Map<String, dynamic>))
          .toList(),
    );

Map<String, dynamic> _$SyncTeamStatusToJson(SyncTeamStatus instance) =>
    <String, dynamic>{
      'computed_at': instance.computedAt.toIso8601String(),
      'date': instance.date,
      'members': instance.members,
    };
