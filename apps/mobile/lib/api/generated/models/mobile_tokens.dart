// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'mobile_tokens.g.dart';

@JsonSerializable()
class MobileTokens {
  const MobileTokens({
    required this.accessToken,
    required this.accessExpiresIn,
    required this.refreshToken,
    required this.refreshExpiresIn,
    this.uploadUntil,
  });

  factory MobileTokens.fromJson(Map<String, Object?> json) =>
      _$MobileTokensFromJson(json);

  @JsonKey(name: 'access_token')
  final String accessToken;
  @JsonKey(name: 'access_expires_in')
  final int accessExpiresIn;
  @JsonKey(name: 'refresh_token')
  final String refreshToken;
  @JsonKey(name: 'refresh_expires_in')
  final int refreshExpiresIn;

  /// Deactivated user (ADR-0038): until this time the access token is accepted only by visit and photo upload, other routes answer 403; then refresh answers 403 AccessRevoked
  @JsonKey(name: 'upload_until')
  final DateTime? uploadUntil;

  Map<String, Object?> toJson() => _$MobileTokensToJson(this);
}
