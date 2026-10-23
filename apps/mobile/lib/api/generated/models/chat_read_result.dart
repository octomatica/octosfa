// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'chat_read_result.g.dart';

@JsonSerializable()
class ChatReadResult {
  const ChatReadResult({required this.readSeq, required this.unreadCount});

  factory ChatReadResult.fromJson(Map<String, Object?> json) =>
      _$ChatReadResultFromJson(json);

  @JsonKey(name: 'read_seq')
  final int readSeq;
  @JsonKey(name: 'unread_count')
  final int unreadCount;

  Map<String, Object?> toJson() => _$ChatReadResultToJson(this);
}
