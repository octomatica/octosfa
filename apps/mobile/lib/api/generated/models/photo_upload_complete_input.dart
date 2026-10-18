// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'photo_upload_complete_input.g.dart';

@JsonSerializable()
class PhotoUploadCompleteInput {
  const PhotoUploadCompleteInput({
    required this.sizeBytes,
    required this.sha256,
  });

  factory PhotoUploadCompleteInput.fromJson(Map<String, Object?> json) =>
      _$PhotoUploadCompleteInputFromJson(json);

  @JsonKey(name: 'size_bytes')
  final int sizeBytes;
  final String sha256;

  Map<String, Object?> toJson() => _$PhotoUploadCompleteInputToJson(this);
}
