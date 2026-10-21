// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_planned_visit.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPlannedVisit _$SyncPlannedVisitFromJson(Map<String, dynamic> json) =>
    SyncPlannedVisit(
      id: json['id'] as String,
      userId: json['user_id'] as String,
      outletId: json['outlet_id'] as String,
      date: json['date'] as String,
      templateKey: json['template_key'] as String?,
      position: (json['position'] as num?)?.toInt(),
      active: json['active'] as bool,
    );

Map<String, dynamic> _$SyncPlannedVisitToJson(SyncPlannedVisit instance) =>
    <String, dynamic>{
      'id': instance.id,
      'user_id': instance.userId,
      'outlet_id': instance.outletId,
      'date': instance.date,
      'template_key': instance.templateKey,
      'position': instance.position,
      'active': instance.active,
    };
