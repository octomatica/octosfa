// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'photo_upload_url.g.dart';

/// uploaded: false — url, headers and expires_at are present; uploaded: true — the photo is already uploaded, they are absent (ADR-0018)
@JsonSerializable()
class PhotoUploadUrl {
  const PhotoUploadUrl({
    required this.uploaded,
    this.url,
    this.headers,
    this.expiresAt,
  });

  factory PhotoUploadUrl.fromJson(Map<String, Object?> json) =>
      _$PhotoUploadUrlFromJson(json);

  final bool uploaded;
  final String? url;
  final Map<String, String>? headers;
  @JsonKey(name: 'expires_at')
  final DateTime? expiresAt;

  Map<String, Object?> toJson() => _$PhotoUploadUrlToJson(this);
}
