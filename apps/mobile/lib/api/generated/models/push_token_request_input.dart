// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'push_token_request_input_locale.dart';
import 'push_token_request_input_platform.dart';

part 'push_token_request_input.g.dart';

@JsonSerializable()
class PushTokenRequestInput {
  const PushTokenRequestInput({
    required this.token,
    required this.platform,
    required this.locale,
  });

  factory PushTokenRequestInput.fromJson(Map<String, Object?> json) =>
      _$PushTokenRequestInputFromJson(json);

  /// FCM registration token of the installation
  final String token;
  final PushTokenRequestInputPlatform platform;

  /// Language of the app's interface: the language of notification texts
  final PushTokenRequestInputLocale locale;

  Map<String, Object?> toJson() => _$PushTokenRequestInputToJson(this);
}
