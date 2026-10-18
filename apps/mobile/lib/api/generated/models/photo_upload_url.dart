// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'photo_upload_url.g.dart';

@JsonSerializable()
class PhotoUploadUrl {
  const PhotoUploadUrl({
    required this.url,
    required this.headers,
    required this.expiresAt,
  });

  factory PhotoUploadUrl.fromJson(Map<String, Object?> json) =>
      _$PhotoUploadUrlFromJson(json);

  final String url;
  final Map<String, String> headers;
  @JsonKey(name: 'expires_at')
  final DateTime expiresAt;

  Map<String, Object?> toJson() => _$PhotoUploadUrlToJson(this);
}
