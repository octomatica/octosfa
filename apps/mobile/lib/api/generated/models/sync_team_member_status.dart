// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_team_last_visit.dart';

part 'sync_team_member_status.g.dart';

@JsonSerializable()
class SyncTeamMemberStatus {
  const SyncTeamMemberStatus({
    required this.userId,
    required this.planned,
    required this.plannedDone,
    required this.completed,
    required this.outsideGeofence,
    required this.lastVisit,
    required this.lastSyncAt,
  });

  factory SyncTeamMemberStatus.fromJson(Map<String, Object?> json) =>
      _$SyncTeamMemberStatusFromJson(json);

  @JsonKey(name: 'user_id')
  final String userId;
  final int planned;
  @JsonKey(name: 'planned_done')
  final int plannedDone;
  final int completed;
  @JsonKey(name: 'outside_geofence')
  final int outsideGeofence;
  @JsonKey(name: 'last_visit')
  final SyncTeamLastVisit? lastVisit;
  @JsonKey(name: 'last_sync_at')
  final DateTime? lastSyncAt;

  Map<String, Object?> toJson() => _$SyncTeamMemberStatusToJson(this);
}
