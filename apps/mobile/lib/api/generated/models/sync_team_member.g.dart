// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_team_member.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncTeamMember _$SyncTeamMemberFromJson(Map<String, dynamic> json) =>
    SyncTeamMember(
      id: json['id'] as String,
      name: json['name'] as String,
      role: SyncTeamMemberRole.fromJson(json['role'] as String),
      supervisorId: json['supervisor_id'] as String?,
    );

Map<String, dynamic> _$SyncTeamMemberToJson(SyncTeamMember instance) =>
    <String, dynamic>{
      'id': instance.id,
      'name': instance.name,
      'role': _$SyncTeamMemberRoleEnumMap[instance.role]!,
      'supervisor_id': instance.supervisorId,
    };

const _$SyncTeamMemberRoleEnumMap = {
  SyncTeamMemberRole.fieldWorker: 'field_worker',
  SyncTeamMemberRole.supervisor: 'supervisor',
  SyncTeamMemberRole.$unknown: r'$unknown',
};
