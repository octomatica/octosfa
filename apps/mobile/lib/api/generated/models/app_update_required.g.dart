// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'app_update_required.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

AppUpdateRequired _$AppUpdateRequiredFromJson(Map<String, dynamic> json) =>
    AppUpdateRequired(
      statusCode: AppUpdateRequiredStatusCode.fromJson(
        json['statusCode'] as num,
      ),
      error: json['error'] as String,
      message: json['message'] as String,
      code: AppUpdateRequiredCode.fromJson(json['code'] as String),
      minAppVersion: json['min_app_version'] as String,
    );

Map<String, dynamic> _$AppUpdateRequiredToJson(AppUpdateRequired instance) =>
    <String, dynamic>{
      'statusCode': _$AppUpdateRequiredStatusCodeEnumMap[instance.statusCode]!,
      'error': instance.error,
      'message': instance.message,
      'code': _$AppUpdateRequiredCodeEnumMap[instance.code]!,
      'min_app_version': instance.minAppVersion,
    };

const _$AppUpdateRequiredStatusCodeEnumMap = {
  AppUpdateRequiredStatusCode.value426: 426,
  AppUpdateRequiredStatusCode.$unknown: r'$unknown',
};

const _$AppUpdateRequiredCodeEnumMap = {
  AppUpdateRequiredCode.appUpdateRequired: 'app_update_required',
  AppUpdateRequiredCode.$unknown: r'$unknown',
};
