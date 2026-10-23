// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_kind.dart';
import 'chat_message_preview.dart';
import 'chat_person.dart';

part 'chat.g.dart';

@JsonSerializable()
class Chat {
  const Chat({
    required this.id,
    required this.kind,
    required this.title,
    required this.peer,
    required this.supervisor,
    required this.lastSeq,
    required this.readSeq,
    required this.unreadCount,
    required this.lastMessage,
    required this.canWrite,
    required this.createdAt,
  });

  factory Chat.fromJson(Map<String, Object?> json) => _$ChatFromJson(json);

  final String id;
  final ChatKind kind;
  final String? title;
  final ChatPerson? peer;
  final ChatPerson? supervisor;
  @JsonKey(name: 'last_seq')
  final int lastSeq;
  @JsonKey(name: 'read_seq')
  final int readSeq;
  @JsonKey(name: 'unread_count')
  final int unreadCount;
  @JsonKey(name: 'last_message')
  final ChatMessagePreview? lastMessage;
  @JsonKey(name: 'can_write')
  final bool canWrite;
  @JsonKey(name: 'created_at')
  final DateTime createdAt;

  Map<String, Object?> toJson() => _$ChatToJson(this);
}
