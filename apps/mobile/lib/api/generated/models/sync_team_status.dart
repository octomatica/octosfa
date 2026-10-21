// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_team_member_status.dart';

part 'sync_team_status.g.dart';

@JsonSerializable()
class SyncTeamStatus {
  const SyncTeamStatus({
    required this.computedAt,
    required this.date,
    required this.members,
  });

  factory SyncTeamStatus.fromJson(Map<String, Object?> json) =>
      _$SyncTeamStatusFromJson(json);

  @JsonKey(name: 'computed_at')
  final DateTime computedAt;
  final String date;
  final List<SyncTeamMemberStatus> members;

  Map<String, Object?> toJson() => _$SyncTeamStatusToJson(this);
}
