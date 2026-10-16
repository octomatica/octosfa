// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'device_registration_input.dart';

part 'mobile_login_request_input.g.dart';

@JsonSerializable()
class MobileLoginRequestInput {
  const MobileLoginRequestInput({
    required this.email,
    required this.password,
    required this.device,
  });

  factory MobileLoginRequestInput.fromJson(Map<String, Object?> json) =>
      _$MobileLoginRequestInputFromJson(json);

  final String email;
  final String password;
  final DeviceRegistrationInput device;

  Map<String, Object?> toJson() => _$MobileLoginRequestInputToJson(this);
}
