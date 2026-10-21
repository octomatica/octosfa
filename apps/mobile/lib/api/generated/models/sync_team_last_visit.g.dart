// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_team_last_visit.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncTeamLastVisit _$SyncTeamLastVisitFromJson(Map<String, dynamic> json) =>
    SyncTeamLastVisit(
      outletId: json['outlet_id'] as String,
      outletName: json['outlet_name'] as String?,
      startedAt: DateTime.parse(json['started_at'] as String),
      finishedAt: json['finished_at'] == null
          ? null
          : DateTime.parse(json['finished_at'] as String),
    );

Map<String, dynamic> _$SyncTeamLastVisitToJson(SyncTeamLastVisit instance) =>
    <String, dynamic>{
      'outlet_id': instance.outletId,
      'outlet_name': instance.outletName,
      'started_at': instance.startedAt.toIso8601String(),
      'finished_at': instance.finishedAt?.toIso8601String(),
    };
