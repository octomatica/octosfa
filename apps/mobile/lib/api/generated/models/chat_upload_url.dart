// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'chat_upload_url.g.dart';

@JsonSerializable()
class ChatUploadUrl {
  const ChatUploadUrl({
    required this.uploaded,
    this.url,
    this.headers,
    this.expiresAt,
  });

  factory ChatUploadUrl.fromJson(Map<String, Object?> json) =>
      _$ChatUploadUrlFromJson(json);

  final bool uploaded;
  final String? url;
  final Map<String, String>? headers;
  @JsonKey(name: 'expires_at')
  final DateTime? expiresAt;

  Map<String, Object?> toJson() => _$ChatUploadUrlToJson(this);
}
