// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_attachment_kind.dart';

part 'chat_attachment.g.dart';

/// A photo or file of a message (ADR-0106 п. 6)
@JsonSerializable()
class ChatAttachment {
  const ChatAttachment({
    required this.id,
    required this.kind,
    required this.contentType,
    required this.sizeBytes,
    required this.fileName,
    required this.deleted,
    required this.url,
    required this.previewUrl,
    required this.linksExpireAt,
  });

  factory ChatAttachment.fromJson(Map<String, Object?> json) =>
      _$ChatAttachmentFromJson(json);

  final String id;
  final ChatAttachmentKind kind;
  @JsonKey(name: 'content_type')
  final String contentType;
  @JsonKey(name: 'size_bytes')
  final int sizeBytes;
  @JsonKey(name: 'file_name')
  final String fileName;
  final bool deleted;
  final String? url;
  @JsonKey(name: 'preview_url')
  final String? previewUrl;
  @JsonKey(name: 'links_expire_at')
  final DateTime? linksExpireAt;

  Map<String, Object?> toJson() => _$ChatAttachmentToJson(this);
}
