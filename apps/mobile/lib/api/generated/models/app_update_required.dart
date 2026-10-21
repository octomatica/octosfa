// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'app_update_required_code.dart';
import 'app_update_required_status_code.dart';

part 'app_update_required.g.dart';

/// The app is older than the minimum version (ADR-0044): keep sending the outbox, start no new visits, ask to update the app between visits (RFC-4)
@JsonSerializable()
class AppUpdateRequired {
  const AppUpdateRequired({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
    required this.minAppVersion,
  });

  factory AppUpdateRequired.fromJson(Map<String, Object?> json) =>
      _$AppUpdateRequiredFromJson(json);

  final AppUpdateRequiredStatusCode statusCode;
  final String error;
  final String message;
  final AppUpdateRequiredCode code;
  @JsonKey(name: 'min_app_version')
  final String minAppVersion;

  Map<String, Object?> toJson() => _$AppUpdateRequiredToJson(this);
}
