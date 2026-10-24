// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_message_preview.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatMessagePreview _$ChatMessagePreviewFromJson(Map<String, dynamic> json) =>
    ChatMessagePreview(
      id: json['id'] as String,
      seq: (json['seq'] as num).toInt(),
      author: ChatPerson.fromJson(json['author'] as Map<String, dynamic>),
      text: json['text'] as String,
      entity: json['entity'] == null
          ? null
          : ChatEntity.fromJson(json['entity'] as Map<String, dynamic>),
      attachments: (json['attachments'] as List<dynamic>)
          .map((e) => ChatAttachment.fromJson(e as Map<String, dynamic>))
          .toList(),
      createdAt: DateTime.parse(json['created_at'] as String),
      deletedAt: json['deleted_at'] == null
          ? null
          : DateTime.parse(json['deleted_at'] as String),
    );

Map<String, dynamic> _$ChatMessagePreviewToJson(ChatMessagePreview instance) =>
    <String, dynamic>{
      'id': instance.id,
      'seq': instance.seq,
      'author': instance.author,
      'text': instance.text,
      'entity': instance.entity,
      'attachments': instance.attachments,
      'created_at': instance.createdAt.toIso8601String(),
      'deleted_at': instance.deletedAt?.toIso8601String(),
    };
