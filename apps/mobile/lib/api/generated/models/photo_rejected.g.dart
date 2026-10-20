// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'photo_rejected.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

PhotoRejected _$PhotoRejectedFromJson(Map<String, dynamic> json) =>
    PhotoRejected(
      statusCode: (json['statusCode'] as num).toInt(),
      error: json['error'] as String,
      message: json['message'] as String,
      code: PhotoRejectedCode.fromJson(json['code'] as String),
    );

Map<String, dynamic> _$PhotoRejectedToJson(PhotoRejected instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$PhotoRejectedCodeEnumMap[instance.code]!,
    };

const _$PhotoRejectedCodeEnumMap = {
  PhotoRejectedCode.photoNotFound: 'photo_not_found',
  PhotoRejectedCode.notUploaded: 'not_uploaded',
  PhotoRejectedCode.sizeMismatch: 'size_mismatch',
  PhotoRejectedCode.conflict: 'conflict',
  PhotoRejectedCode.$unknown: r'$unknown',
};
