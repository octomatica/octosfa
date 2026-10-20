// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'device_registration_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

DeviceRegistrationInput _$DeviceRegistrationInputFromJson(
  Map<String, dynamic> json,
) => DeviceRegistrationInput(
  deviceId: json['device_id'] as String,
  model: json['model'] as String,
  osVersion: json['os_version'] as String,
  appVersion: json['app_version'] as String,
);

Map<String, dynamic> _$DeviceRegistrationInputToJson(
  DeviceRegistrationInput instance,
) => <String, dynamic>{
  'device_id': instance.deviceId,
  'model': instance.model,
  'os_version': instance.osVersion,
  'app_version': instance.appVersion,
};
