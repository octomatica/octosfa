// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_cancel_reason.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncCancelReason _$SyncCancelReasonFromJson(Map<String, dynamic> json) =>
    SyncCancelReason(
      key: json['key'] as String,
      name: json['name'] as String,
      active: json['active'] as bool,
    );

Map<String, dynamic> _$SyncCancelReasonToJson(SyncCancelReason instance) =>
    <String, dynamic>{
      'key': instance.key,
      'name': instance.name,
      'active': instance.active,
    };
