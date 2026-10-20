// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'mobile_login_request_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

MobileLoginRequestInput _$MobileLoginRequestInputFromJson(
  Map<String, dynamic> json,
) => MobileLoginRequestInput(
  email: json['email'] as String,
  password: json['password'] as String,
  device: DeviceRegistrationInput.fromJson(
    json['device'] as Map<String, dynamic>,
  ),
);

Map<String, dynamic> _$MobileLoginRequestInputToJson(
  MobileLoginRequestInput instance,
) => <String, dynamic>{
  'email': instance.email,
  'password': instance.password,
  'device': instance.device,
};
