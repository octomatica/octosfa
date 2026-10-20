// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'access_revoked_code.dart';

part 'access_revoked.g.dart';

/// The device is revoked or the upload window of a deactivated user is over (ADR-0038): delete local data, unsent outbox included, and show the sign-in screen
@JsonSerializable()
class AccessRevoked {
  const AccessRevoked({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
  });

  factory AccessRevoked.fromJson(Map<String, Object?> json) =>
      _$AccessRevokedFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final AccessRevokedCode code;

  Map<String, Object?> toJson() => _$AccessRevokedToJson(this);
}
