// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'mobile_tokens.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

MobileTokens _$MobileTokensFromJson(Map<String, dynamic> json) => MobileTokens(
  accessToken: json['access_token'] as String,
  accessExpiresIn: (json['access_expires_in'] as num).toInt(),
  refreshToken: json['refresh_token'] as String,
  refreshExpiresIn: (json['refresh_expires_in'] as num).toInt(),
  uploadUntil: json['upload_until'] == null
      ? null
      : DateTime.parse(json['upload_until'] as String),
);

Map<String, dynamic> _$MobileTokensToJson(MobileTokens instance) =>
    <String, dynamic>{
      'access_token': instance.accessToken,
      'access_expires_in': instance.accessExpiresIn,
      'refresh_token': instance.refreshToken,
      'refresh_expires_in': instance.refreshExpiresIn,
      'upload_until': instance.uploadUntil?.toIso8601String(),
    };
