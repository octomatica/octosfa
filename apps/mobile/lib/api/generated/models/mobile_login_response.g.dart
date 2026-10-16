// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'mobile_login_response.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

MobileLoginResponse _$MobileLoginResponseFromJson(Map<String, dynamic> json) =>
    MobileLoginResponse(
      accessToken: json['access_token'] as String,
      accessExpiresIn: (json['access_expires_in'] as num).toInt(),
      refreshToken: json['refresh_token'] as String,
      refreshExpiresIn: (json['refresh_expires_in'] as num).toInt(),
      user: User.fromJson(json['user'] as Map<String, dynamic>),
      project: Project.fromJson(json['project'] as Map<String, dynamic>),
    );

Map<String, dynamic> _$MobileLoginResponseToJson(
  MobileLoginResponse instance,
) => <String, dynamic>{
  'access_token': instance.accessToken,
  'access_expires_in': instance.accessExpiresIn,
  'refresh_token': instance.refreshToken,
  'refresh_expires_in': instance.refreshExpiresIn,
  'user': instance.user,
  'project': instance.project,
};
