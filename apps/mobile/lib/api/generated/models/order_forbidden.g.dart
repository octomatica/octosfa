// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'order_forbidden.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

OrderForbidden _$OrderForbiddenFromJson(Map<String, dynamic> json) =>
    OrderForbidden(
      statusCode: (json['statusCode'] as num).toInt(),
      error: json['error'] as String,
      message: json['message'] as String,
      code: json['code'] == null
          ? null
          : OrderForbiddenCode.fromJson(json['code'] as String),
    );

Map<String, dynamic> _$OrderForbiddenToJson(OrderForbidden instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$OrderForbiddenCodeEnumMap[instance.code],
    };

const _$OrderForbiddenCodeEnumMap = {
  OrderForbiddenCode.ordersNotAllowed: 'orders_not_allowed',
  OrderForbiddenCode.$unknown: r'$unknown',
};
