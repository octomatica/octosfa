// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_entity_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatEntityInput _$ChatEntityInputFromJson(Map<String, dynamic> json) =>
    ChatEntityInput(
      kind: ChatEntityKindInput.fromJson(json['kind'] as String),
      id: json['id'] as String,
    );

Map<String, dynamic> _$ChatEntityInputToJson(ChatEntityInput instance) =>
    <String, dynamic>{
      'kind': _$ChatEntityKindInputEnumMap[instance.kind]!,
      'id': instance.id,
    };

const _$ChatEntityKindInputEnumMap = {
  ChatEntityKindInput.outlet: 'outlet',
  ChatEntityKindInput.visit: 'visit',
  ChatEntityKindInput.task: 'task',
  ChatEntityKindInput.$unknown: r'$unknown',
};
