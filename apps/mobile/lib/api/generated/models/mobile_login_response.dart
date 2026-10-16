// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'project.dart';
import 'user.dart';

part 'mobile_login_response.g.dart';

@JsonSerializable()
class MobileLoginResponse {
  const MobileLoginResponse({
    required this.accessToken,
    required this.accessExpiresIn,
    required this.refreshToken,
    required this.refreshExpiresIn,
    required this.user,
    required this.project,
  });

  factory MobileLoginResponse.fromJson(Map<String, Object?> json) =>
      _$MobileLoginResponseFromJson(json);

  @JsonKey(name: 'access_token')
  final String accessToken;
  @JsonKey(name: 'access_expires_in')
  final int accessExpiresIn;
  @JsonKey(name: 'refresh_token')
  final String refreshToken;
  @JsonKey(name: 'refresh_expires_in')
  final int refreshExpiresIn;
  final User user;
  final Project project;

  Map<String, Object?> toJson() => _$MobileLoginResponseToJson(this);
}
