// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_attachment.dart';
import 'chat_entity.dart';
import 'chat_person.dart';

part 'chat_message_preview.g.dart';

/// The last message of a chat in the list
@JsonSerializable()
class ChatMessagePreview {
  const ChatMessagePreview({
    required this.id,
    required this.seq,
    required this.author,
    required this.text,
    required this.entity,
    required this.attachments,
    required this.createdAt,
    required this.deletedAt,
  });

  factory ChatMessagePreview.fromJson(Map<String, Object?> json) =>
      _$ChatMessagePreviewFromJson(json);

  final String id;
  final int seq;
  final ChatPerson author;
  final String text;
  final ChatEntity? entity;
  final List<ChatAttachment> attachments;
  @JsonKey(name: 'created_at')
  final DateTime createdAt;
  @JsonKey(name: 'deleted_at')
  final DateTime? deletedAt;

  Map<String, Object?> toJson() => _$ChatMessagePreviewToJson(this);
}
