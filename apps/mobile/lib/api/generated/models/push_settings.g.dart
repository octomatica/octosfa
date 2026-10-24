// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'push_settings.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

PushSettings _$PushSettingsFromJson(Map<String, dynamic> json) => PushSettings(
  tasks: json['tasks'] as bool,
  chatMessages: json['chat_messages'] as bool,
);

Map<String, dynamic> _$PushSettingsToJson(PushSettings instance) =>
    <String, dynamic>{
      'tasks': instance.tasks,
      'chat_messages': instance.chatMessages,
    };
