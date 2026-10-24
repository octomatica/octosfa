// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'push_settings_update_input.g.dart';

/// Only the switches to change; the others keep their value
@JsonSerializable()
class PushSettingsUpdateInput {
  const PushSettingsUpdateInput({this.tasks, this.chatMessages});

  factory PushSettingsUpdateInput.fromJson(Map<String, Object?> json) =>
      _$PushSettingsUpdateInputFromJson(json);

  /// «Tasks»: a new task
  final bool? tasks;

  /// «Chat messages»: direct, group and team chats; announcements always come
  @JsonKey(name: 'chat_messages')
  final bool? chatMessages;

  Map<String, Object?> toJson() => _$PushSettingsUpdateInputToJson(this);
}
