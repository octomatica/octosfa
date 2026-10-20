// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'access_revoked.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

AccessRevoked _$AccessRevokedFromJson(Map<String, dynamic> json) =>
    AccessRevoked(
      statusCode: (json['statusCode'] as num).toInt(),
      error: json['error'] as String,
      message: json['message'] as String,
      code: AccessRevokedCode.fromJson(json['code'] as String),
    );

Map<String, dynamic> _$AccessRevokedToJson(AccessRevoked instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$AccessRevokedCodeEnumMap[instance.code]!,
    };

const _$AccessRevokedCodeEnumMap = {
  AccessRevokedCode.userDeactivated: 'user_deactivated',
  AccessRevokedCode.deviceRevoked: 'device_revoked',
  AccessRevokedCode.$unknown: r'$unknown',
};
