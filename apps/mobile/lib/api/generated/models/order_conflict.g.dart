// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'order_conflict.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

OrderConflict _$OrderConflictFromJson(Map<String, dynamic> json) =>
    OrderConflict(
      statusCode: (json['statusCode'] as num).toInt(),
      error: json['error'] as String,
      message: json['message'] as String,
      code: OrderConflictCode.fromJson(json['code'] as String),
    );

Map<String, dynamic> _$OrderConflictToJson(OrderConflict instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$OrderConflictCodeEnumMap[instance.code]!,
    };

const _$OrderConflictCodeEnumMap = {
  OrderConflictCode.conflict: 'conflict',
  OrderConflictCode.$unknown: r'$unknown',
};
