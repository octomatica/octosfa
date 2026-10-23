// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_reply.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatReply _$ChatReplyFromJson(Map<String, dynamic> json) => ChatReply(
  id: json['id'] as String,
  seq: (json['seq'] as num).toInt(),
  author: ChatPerson.fromJson(json['author'] as Map<String, dynamic>),
  text: json['text'] as String,
  deleted: json['deleted'] as bool,
);

Map<String, dynamic> _$ChatReplyToJson(ChatReply instance) => <String, dynamic>{
  'id': instance.id,
  'seq': instance.seq,
  'author': instance.author,
  'text': instance.text,
  'deleted': instance.deleted,
};
