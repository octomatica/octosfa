// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_status_visits.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncStatusVisits _$SyncStatusVisitsFromJson(Map<String, dynamic> json) =>
    SyncStatusVisits(
      received: (json['received'] as num).toInt(),
      lastReceivedAt: json['last_received_at'] == null
          ? null
          : DateTime.parse(json['last_received_at'] as String),
      cancelled: (json['cancelled'] as num).toInt(),
      corrected: (json['corrected'] as num).toInt(),
    );

Map<String, dynamic> _$SyncStatusVisitsToJson(SyncStatusVisits instance) =>
    <String, dynamic>{
      'received': instance.received,
      'last_received_at': instance.lastReceivedAt?.toIso8601String(),
      'cancelled': instance.cancelled,
      'corrected': instance.corrected,
    };
