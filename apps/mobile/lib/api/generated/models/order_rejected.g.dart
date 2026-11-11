// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'order_rejected.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

OrderRejected _$OrderRejectedFromJson(Map<String, dynamic> json) =>
    OrderRejected(
      statusCode: (json['statusCode'] as num).toInt(),
      error: json['error'] as String,
      message: json['message'] as String,
      code: OrderRejectedCode.fromJson(json['code'] as String),
      errors: (json['errors'] as List<dynamic>)
          .map((e) => OrderFieldError.fromJson(e as Map<String, dynamic>))
          .toList(),
    );

Map<String, dynamic> _$OrderRejectedToJson(OrderRejected instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$OrderRejectedCodeEnumMap[instance.code]!,
      'errors': instance.errors,
    };

const _$OrderRejectedCodeEnumMap = {
  OrderRejectedCode.deliveryDateNotFuture: 'delivery_date_not_future',
  OrderRejectedCode.deliveryDateClosed: 'delivery_date_closed',
  OrderRejectedCode.contractInactive: 'contract_inactive',
  OrderRejectedCode.noPrice: 'no_price',
  OrderRejectedCode.validation: 'validation',
  OrderRejectedCode.$unknown: r'$unknown',
};
