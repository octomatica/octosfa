// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_attachment.dart';
import 'chat_entity.dart';
import 'chat_person.dart';
import 'chat_reply.dart';

part 'chat_message.g.dart';

@JsonSerializable()
class ChatMessage {
  const ChatMessage({
    required this.id,
    required this.chatId,
    required this.seq,
    required this.author,
    required this.text,
    required this.replyTo,
    required this.entity,
    required this.attachments,
    required this.createdAt,
    required this.deletedAt,
    required this.readCount,
  });

  factory ChatMessage.fromJson(Map<String, Object?> json) =>
      _$ChatMessageFromJson(json);

  final String id;
  @JsonKey(name: 'chat_id')
  final String chatId;
  final int seq;
  final ChatPerson author;
  final String text;
  @JsonKey(name: 'reply_to')
  final ChatReply? replyTo;
  final ChatEntity? entity;
  final List<ChatAttachment> attachments;
  @JsonKey(name: 'created_at')
  final DateTime createdAt;
  @JsonKey(name: 'deleted_at')
  final DateTime? deletedAt;
  @JsonKey(name: 'read_count')
  final int readCount;

  Map<String, Object?> toJson() => _$ChatMessageToJson(this);
}
