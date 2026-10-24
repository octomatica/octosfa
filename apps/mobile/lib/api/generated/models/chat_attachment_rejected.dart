// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_attachment_rejected_code.dart';

part 'chat_attachment_rejected.g.dart';

@JsonSerializable()
class ChatAttachmentRejected {
  const ChatAttachmentRejected({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
  });

  factory ChatAttachmentRejected.fromJson(Map<String, Object?> json) =>
      _$ChatAttachmentRejectedFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final ChatAttachmentRejectedCode code;

  Map<String, Object?> toJson() => _$ChatAttachmentRejectedToJson(this);
}
