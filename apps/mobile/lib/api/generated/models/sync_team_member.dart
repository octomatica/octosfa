// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_team_member_role.dart';

part 'sync_team_member.g.dart';

@JsonSerializable()
class SyncTeamMember {
  const SyncTeamMember({
    required this.id,
    required this.name,
    required this.role,
    required this.supervisorId,
  });

  factory SyncTeamMember.fromJson(Map<String, Object?> json) =>
      _$SyncTeamMemberFromJson(json);

  final String id;
  final String name;
  final SyncTeamMemberRole role;
  @JsonKey(name: 'supervisor_id')
  final String? supervisorId;

  Map<String, Object?> toJson() => _$SyncTeamMemberToJson(this);
}
