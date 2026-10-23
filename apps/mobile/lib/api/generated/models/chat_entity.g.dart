// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_entity.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatEntity _$ChatEntityFromJson(Map<String, dynamic> json) => ChatEntity(
  kind: ChatEntityKind.fromJson(json['kind'] as String),
  id: json['id'] as String,
);

Map<String, dynamic> _$ChatEntityToJson(ChatEntity instance) =>
    <String, dynamic>{
      'kind': _$ChatEntityKindEnumMap[instance.kind]!,
      'id': instance.id,
    };

const _$ChatEntityKindEnumMap = {
  ChatEntityKind.outlet: 'outlet',
  ChatEntityKind.visit: 'visit',
  ChatEntityKind.task: 'task',
  ChatEntityKind.$unknown: r'$unknown',
};
