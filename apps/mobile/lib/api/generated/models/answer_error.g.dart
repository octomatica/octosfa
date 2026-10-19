// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'answer_error.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

AnswerError _$AnswerErrorFromJson(Map<String, dynamic> json) => AnswerError(
  key: json['key'] as String,
  code: AnswerErrorCode.fromJson(json['code'] as String),
  product: json['product'] as String?,
);

Map<String, dynamic> _$AnswerErrorToJson(AnswerError instance) =>
    <String, dynamic>{
      'key': instance.key,
      'product': instance.product,
      'code': _$AnswerErrorCodeEnumMap[instance.code]!,
    };

const _$AnswerErrorCodeEnumMap = {
  AnswerErrorCode.valueRequired: 'required',
  AnswerErrorCode.invalidValue: 'invalid_value',
  AnswerErrorCode.tooFew: 'too_few',
  AnswerErrorCode.tooMany: 'too_many',
  AnswerErrorCode.unknownKey: 'unknown_key',
  AnswerErrorCode.unknownProduct: 'unknown_product',
  AnswerErrorCode.duplicate: 'duplicate',
  AnswerErrorCode.tooSmall: 'too_small',
  AnswerErrorCode.tooLarge: 'too_large',
  AnswerErrorCode.tooLong: 'too_long',
  AnswerErrorCode.invalidRange: 'invalid_range',
  AnswerErrorCode.periodTooLong: 'period_too_long',
  AnswerErrorCode.$unknown: r'$unknown',
};
