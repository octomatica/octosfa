// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_status_photos.g.dart';

@JsonSerializable()
class SyncStatusPhotos {
  const SyncStatusPhotos({required this.uploaded, required this.missing});

  factory SyncStatusPhotos.fromJson(Map<String, Object?> json) =>
      _$SyncStatusPhotosFromJson(json);

  final int uploaded;
  final int missing;

  Map<String, Object?> toJson() => _$SyncStatusPhotosToJson(this);
}
