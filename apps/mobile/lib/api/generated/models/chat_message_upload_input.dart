// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_entity_input.dart';

part 'chat_message_upload_input.g.dart';

@JsonSerializable()
class ChatMessageUploadInput {
  const ChatMessageUploadInput({
    required this.text,
    this.replyToId,
    this.entity,
    this.attachmentIds,
  });

  factory ChatMessageUploadInput.fromJson(Map<String, Object?> json) =>
      _$ChatMessageUploadInputFromJson(json);

  final String text;
  @JsonKey(name: 'reply_to_id')
  final String? replyToId;
  final ChatEntityInput? entity;
  @JsonKey(name: 'attachment_ids')
  final List<String>? attachmentIds;

  Map<String, Object?> toJson() => _$ChatMessageUploadInputToJson(this);
}
