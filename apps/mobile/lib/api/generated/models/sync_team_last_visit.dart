// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_team_last_visit.g.dart';

@JsonSerializable()
class SyncTeamLastVisit {
  const SyncTeamLastVisit({
    required this.outletId,
    required this.outletName,
    required this.startedAt,
    required this.finishedAt,
  });

  factory SyncTeamLastVisit.fromJson(Map<String, Object?> json) =>
      _$SyncTeamLastVisitFromJson(json);

  @JsonKey(name: 'outlet_id')
  final String outletId;
  @JsonKey(name: 'outlet_name')
  final String? outletName;
  @JsonKey(name: 'started_at')
  final DateTime startedAt;
  @JsonKey(name: 'finished_at')
  final DateTime? finishedAt;

  Map<String, Object?> toJson() => _$SyncTeamLastVisitToJson(this);
}
