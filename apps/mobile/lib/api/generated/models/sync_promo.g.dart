// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_promo.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPromo _$SyncPromoFromJson(Map<String, dynamic> json) => SyncPromo(
  id: json['id'] as String,
  name: json['name'] as String,
  startsOn: json['starts_on'] as String,
  endsOn: json['ends_on'] as String,
);

Map<String, dynamic> _$SyncPromoToJson(SyncPromo instance) => <String, dynamic>{
  'id': instance.id,
  'name': instance.name,
  'starts_on': instance.startsOn,
  'ends_on': instance.endsOn,
};
