// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_status_response.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncStatusResponse _$SyncStatusResponseFromJson(Map<String, dynamic> json) =>
    SyncStatusResponse(
      serverTime: DateTime.parse(json['server_time'] as String),
      windowDays: (json['window_days'] as num).toInt(),
      visits: SyncStatusVisits.fromJson(json['visits'] as Map<String, dynamic>),
      photos: SyncStatusPhotos.fromJson(json['photos'] as Map<String, dynamic>),
      rejections: (json['rejections'] as List<dynamic>)
          .map((e) => SyncStatusRejection.fromJson(e as Map<String, dynamic>))
          .toList(),
    );

Map<String, dynamic> _$SyncStatusResponseToJson(SyncStatusResponse instance) =>
    <String, dynamic>{
      'server_time': instance.serverTime.toIso8601String(),
      'window_days': instance.windowDays,
      'visits': instance.visits,
      'photos': instance.photos,
      'rejections': instance.rejections,
    };
