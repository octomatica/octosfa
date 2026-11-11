// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'order_field_error.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

OrderFieldError _$OrderFieldErrorFromJson(Map<String, dynamic> json) =>
    OrderFieldError(
      field: json['field'] as String,
      line: (json['line'] as num?)?.toInt(),
      code: json['code'] as String,
    );

Map<String, dynamic> _$OrderFieldErrorToJson(OrderFieldError instance) =>
    <String, dynamic>{
      'field': instance.field,
      'line': instance.line,
      'code': instance.code,
    };
