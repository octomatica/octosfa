// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_person.dart';

part 'chat_reply.g.dart';

/// The message a reply quotes
@JsonSerializable()
class ChatReply {
  const ChatReply({
    required this.id,
    required this.seq,
    required this.author,
    required this.text,
    required this.deleted,
  });

  factory ChatReply.fromJson(Map<String, Object?> json) =>
      _$ChatReplyFromJson(json);

  final String id;
  final int seq;
  final ChatPerson author;
  final String text;
  final bool deleted;

  Map<String, Object?> toJson() => _$ChatReplyToJson(this);
}
