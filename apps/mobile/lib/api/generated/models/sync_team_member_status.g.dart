// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_team_member_status.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncTeamMemberStatus _$SyncTeamMemberStatusFromJson(
  Map<String, dynamic> json,
) => SyncTeamMemberStatus(
  userId: json['user_id'] as String,
  planned: (json['planned'] as num).toInt(),
  plannedDone: (json['planned_done'] as num).toInt(),
  completed: (json['completed'] as num).toInt(),
  outsideGeofence: (json['outside_geofence'] as num).toInt(),
  lastVisit: json['last_visit'] == null
      ? null
      : SyncTeamLastVisit.fromJson(json['last_visit'] as Map<String, dynamic>),
  lastSyncAt: json['last_sync_at'] == null
      ? null
      : DateTime.parse(json['last_sync_at'] as String),
);

Map<String, dynamic> _$SyncTeamMemberStatusToJson(
  SyncTeamMemberStatus instance,
) => <String, dynamic>{
  'user_id': instance.userId,
  'planned': instance.planned,
  'planned_done': instance.plannedDone,
  'completed': instance.completed,
  'outside_geofence': instance.outsideGeofence,
  'last_visit': instance.lastVisit,
  'last_sync_at': instance.lastSyncAt?.toIso8601String(),
};
