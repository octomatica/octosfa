// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_read_result.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatReadResult _$ChatReadResultFromJson(Map<String, dynamic> json) =>
    ChatReadResult(
      readSeq: (json['read_seq'] as num).toInt(),
      unreadCount: (json['unread_count'] as num).toInt(),
    );

Map<String, dynamic> _$ChatReadResultToJson(ChatReadResult instance) =>
    <String, dynamic>{
      'read_seq': instance.readSeq,
      'unread_count': instance.unreadCount,
    };
