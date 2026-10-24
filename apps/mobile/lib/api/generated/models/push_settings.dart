// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'push_settings.g.dart';

@JsonSerializable()
class PushSettings {
  const PushSettings({required this.tasks, required this.chatMessages});

  factory PushSettings.fromJson(Map<String, Object?> json) =>
      _$PushSettingsFromJson(json);

  /// «Tasks»: a new task
  final bool tasks;

  /// «Chat messages»: direct, group and team chats; announcements always come
  @JsonKey(name: 'chat_messages')
  final bool chatMessages;

  Map<String, Object?> toJson() => _$PushSettingsToJson(this);
}
