// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_message.dart';

part 'chat_history.g.dart';

@JsonSerializable()
class ChatHistory {
  const ChatHistory({
    required this.messages,
    required this.hasMore,
    required this.lastSeq,
    required this.readSeq,
  });

  factory ChatHistory.fromJson(Map<String, Object?> json) =>
      _$ChatHistoryFromJson(json);

  final List<ChatMessage> messages;
  @JsonKey(name: 'has_more')
  final bool hasMore;
  @JsonKey(name: 'last_seq')
  final int lastSeq;
  @JsonKey(name: 'read_seq')
  final int readSeq;

  Map<String, Object?> toJson() => _$ChatHistoryToJson(this);
}
