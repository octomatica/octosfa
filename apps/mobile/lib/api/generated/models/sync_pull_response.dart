// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_project_settings.dart';
import 'sync_pulled_streams.dart';
import 'sync_team_status.dart';

part 'sync_pull_response.g.dart';

@JsonSerializable()
class SyncPullResponse {
  const SyncPullResponse({
    required this.configVersion,
    required this.settings,
    required this.streams,
    this.teamStatus,
  });

  factory SyncPullResponse.fromJson(Map<String, Object?> json) =>
      _$SyncPullResponseFromJson(json);

  @JsonKey(name: 'config_version')
  final int? configVersion;
  final SyncProjectSettings settings;
  @JsonKey(name: 'team_status')
  final SyncTeamStatus? teamStatus;
  final SyncPulledStreams streams;

  Map<String, Object?> toJson() => _$SyncPullResponseToJson(this);
}
