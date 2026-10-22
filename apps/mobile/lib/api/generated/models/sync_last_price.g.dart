// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_last_price.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncLastPrice _$SyncLastPriceFromJson(Map<String, dynamic> json) =>
    SyncLastPrice(
      outletId: json['outlet_id'] as String,
      productId: json['product_id'] as String,
      questionKey: json['question_key'] as String,
      value: json['value'] as String,
      date: json['date'] as String,
      active: json['active'] as bool,
    );

Map<String, dynamic> _$SyncLastPriceToJson(SyncLastPrice instance) =>
    <String, dynamic>{
      'outlet_id': instance.outletId,
      'product_id': instance.productId,
      'question_key': instance.questionKey,
      'value': instance.value,
      'date': instance.date,
      'active': instance.active,
    };
