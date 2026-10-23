// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_list.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatList _$ChatListFromJson(Map<String, dynamic> json) => ChatList(
  chats: (json['chats'] as List<dynamic>)
      .map((e) => Chat.fromJson(e as Map<String, dynamic>))
      .toList(),
  unreadTotal: (json['unread_total'] as num).toInt(),
);

Map<String, dynamic> _$ChatListToJson(ChatList instance) => <String, dynamic>{
  'chats': instance.chats,
  'unread_total': instance.unreadTotal,
};
