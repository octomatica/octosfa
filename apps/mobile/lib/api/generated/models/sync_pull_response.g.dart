// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_pull_response.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPullResponse _$SyncPullResponseFromJson(
  Map<String, dynamic> json,
) => SyncPullResponse(
  configVersion: (json['config_version'] as num?)?.toInt(),
  settings: SyncProjectSettings.fromJson(
    json['settings'] as Map<String, dynamic>,
  ),
  streams: SyncPulledStreams.fromJson(json['streams'] as Map<String, dynamic>),
  teamStatus: json['team_status'] == null
      ? null
      : SyncTeamStatus.fromJson(json['team_status'] as Map<String, dynamic>),
);

Map<String, dynamic> _$SyncPullResponseToJson(SyncPullResponse instance) =>
    <String, dynamic>{
      'config_version': instance.configVersion,
      'settings': instance.settings,
      'team_status': instance.teamStatus,
      'streams': instance.streams,
    };
