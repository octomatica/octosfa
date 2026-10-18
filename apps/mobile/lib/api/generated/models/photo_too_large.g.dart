// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'photo_too_large.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

PhotoTooLarge _$PhotoTooLargeFromJson(Map<String, dynamic> json) =>
    PhotoTooLarge(
      statusCode: (json['statusCode'] as num).toInt(),
      error: json['error'] as String,
      message: json['message'] as String,
      code: PhotoTooLargeCode.fromJson(json['code'] as String),
    );

Map<String, dynamic> _$PhotoTooLargeToJson(PhotoTooLarge instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$PhotoTooLargeCodeEnumMap[instance.code]!,
    };

const _$PhotoTooLargeCodeEnumMap = {
  PhotoTooLargeCode.tooLarge: 'too_large',
  PhotoTooLargeCode.$unknown: r'$unknown',
};
