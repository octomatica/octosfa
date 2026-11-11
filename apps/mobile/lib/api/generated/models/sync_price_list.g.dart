// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_price_list.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPriceList _$SyncPriceListFromJson(Map<String, dynamic> json) =>
    SyncPriceList(
      id: json['id'] as String,
      name: json['name'] as String,
      active: json['active'] as bool,
    );

Map<String, dynamic> _$SyncPriceListToJson(SyncPriceList instance) =>
    <String, dynamic>{
      'id': instance.id,
      'name': instance.name,
      'active': instance.active,
    };
