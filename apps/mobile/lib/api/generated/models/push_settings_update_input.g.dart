// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'push_settings_update_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

PushSettingsUpdateInput _$PushSettingsUpdateInputFromJson(
  Map<String, dynamic> json,
) => PushSettingsUpdateInput(
  tasks: json['tasks'] as bool?,
  chatMessages: json['chat_messages'] as bool?,
);

Map<String, dynamic> _$PushSettingsUpdateInputToJson(
  PushSettingsUpdateInput instance,
) => <String, dynamic>{
  'tasks': instance.tasks,
  'chat_messages': instance.chatMessages,
};
