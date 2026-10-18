// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'photo_uploaded.g.dart';

@JsonSerializable()
class PhotoUploaded {
  const PhotoUploaded({
    required this.photoId,
    required this.uploadedAt,
    required this.expiresAt,
  });

  factory PhotoUploaded.fromJson(Map<String, Object?> json) =>
      _$PhotoUploadedFromJson(json);

  @JsonKey(name: 'photo_id')
  final String photoId;
  @JsonKey(name: 'uploaded_at')
  final DateTime uploadedAt;
  @JsonKey(name: 'expires_at')
  final DateTime expiresAt;

  Map<String, Object?> toJson() => _$PhotoUploadedToJson(this);
}
