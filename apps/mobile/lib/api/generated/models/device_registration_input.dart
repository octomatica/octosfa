// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'device_registration_input.g.dart';

@JsonSerializable()
class DeviceRegistrationInput {
  const DeviceRegistrationInput({
    required this.deviceId,
    required this.model,
    required this.osVersion,
    required this.appVersion,
  });

  factory DeviceRegistrationInput.fromJson(Map<String, Object?> json) =>
      _$DeviceRegistrationInputFromJson(json);

  @JsonKey(name: 'device_id')
  final String deviceId;
  final String model;
  @JsonKey(name: 'os_version')
  final String osVersion;
  @JsonKey(name: 'app_version')
  final String appVersion;

  Map<String, Object?> toJson() => _$DeviceRegistrationInputToJson(this);
}
