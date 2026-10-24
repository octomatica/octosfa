// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_message.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatMessage _$ChatMessageFromJson(Map<String, dynamic> json) => ChatMessage(
  id: json['id'] as String,
  chatId: json['chat_id'] as String,
  seq: (json['seq'] as num).toInt(),
  author: ChatPerson.fromJson(json['author'] as Map<String, dynamic>),
  text: json['text'] as String,
  replyTo: json['reply_to'] == null
      ? null
      : ChatReply.fromJson(json['reply_to'] as Map<String, dynamic>),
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
  readCount: (json['read_count'] as num).toInt(),
);

Map<String, dynamic> _$ChatMessageToJson(ChatMessage instance) =>
    <String, dynamic>{
      'id': instance.id,
      'chat_id': instance.chatId,
      'seq': instance.seq,
      'author': instance.author,
      'text': instance.text,
      'reply_to': instance.replyTo,
      'entity': instance.entity,
      'attachments': instance.attachments,
      'created_at': instance.createdAt.toIso8601String(),
      'deleted_at': instance.deletedAt?.toIso8601String(),
      'read_count': instance.readCount,
    };
