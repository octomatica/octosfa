// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat.dart';

part 'chat_list.g.dart';

@JsonSerializable()
class ChatList {
  const ChatList({required this.chats, required this.unreadTotal});

  factory ChatList.fromJson(Map<String, Object?> json) =>
      _$ChatListFromJson(json);

  final List<Chat> chats;
  @JsonKey(name: 'unread_total')
  final int unreadTotal;

  Map<String, Object?> toJson() => _$ChatListToJson(this);
}
