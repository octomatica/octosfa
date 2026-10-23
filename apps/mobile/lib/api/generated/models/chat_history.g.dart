// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_history.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatHistory _$ChatHistoryFromJson(Map<String, dynamic> json) => ChatHistory(
  messages: (json['messages'] as List<dynamic>)
      .map((e) => ChatMessage.fromJson(e as Map<String, dynamic>))
      .toList(),
  hasMore: json['has_more'] as bool,
  lastSeq: (json['last_seq'] as num).toInt(),
  readSeq: (json['read_seq'] as num).toInt(),
);

Map<String, dynamic> _$ChatHistoryToJson(ChatHistory instance) =>
    <String, dynamic>{
      'messages': instance.messages,
      'has_more': instance.hasMore,
      'last_seq': instance.lastSeq,
      'read_seq': instance.readSeq,
    };
