// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_content_type_input.dart';

part 'chat_attachment_upload_input.g.dart';

@JsonSerializable()
class ChatAttachmentUploadInput {
  const ChatAttachmentUploadInput({
    required this.contentType,
    required this.sizeBytes,
    required this.fileName,
  });

  factory ChatAttachmentUploadInput.fromJson(Map<String, Object?> json) =>
      _$ChatAttachmentUploadInputFromJson(json);

  @JsonKey(name: 'content_type')
  final ChatContentTypeInput contentType;
  @JsonKey(name: 'size_bytes')
  final int sizeBytes;
  @JsonKey(name: 'file_name')
  final String fileName;

  Map<String, Object?> toJson() => _$ChatAttachmentUploadInputToJson(this);
}
