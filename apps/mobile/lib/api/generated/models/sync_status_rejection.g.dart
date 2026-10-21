// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_status_rejection.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncStatusRejection _$SyncStatusRejectionFromJson(Map<String, dynamic> json) =>
    SyncStatusRejection(
      visitId: json['visit_id'] as String,
      revision: (json['revision'] as num?)?.toInt(),
      httpStatus: (json['http_status'] as num).toInt(),
      code: json['code'] as String,
      receivedAt: DateTime.parse(json['received_at'] as String),
    );

Map<String, dynamic> _$SyncStatusRejectionToJson(
  SyncStatusRejection instance,
) => <String, dynamic>{
  'visit_id': instance.visitId,
  'revision': instance.revision,
  'http_status': instance.httpStatus,
  'code': instance.code,
  'received_at': instance.receivedAt.toIso8601String(),
};
