// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'db_key_refused.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

DbKeyRefused _$DbKeyRefusedFromJson(Map<String, dynamic> json) => DbKeyRefused(
  statusCode: (json['statusCode'] as num).toInt(),
  error: json['error'] as String,
  message: json['message'] as String,
  code: DbKeyRefusedCode.fromJson(json['code'] as String),
);

Map<String, dynamic> _$DbKeyRefusedToJson(DbKeyRefused instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$DbKeyRefusedCodeEnumMap[instance.code]!,
    };

const _$DbKeyRefusedCodeEnumMap = {
  DbKeyRefusedCode.dbKeyNotFound: 'db_key_not_found',
  DbKeyRefusedCode.otherUser: 'other_user',
  DbKeyRefusedCode.$unknown: r'$unknown',
};
