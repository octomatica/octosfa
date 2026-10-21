// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'task_example_photo_link.g.dart';

@JsonSerializable()
class TaskExamplePhotoLink {
  const TaskExamplePhotoLink({required this.url, required this.expiresAt});

  factory TaskExamplePhotoLink.fromJson(Map<String, Object?> json) =>
      _$TaskExamplePhotoLinkFromJson(json);

  final String url;
  @JsonKey(name: 'expires_at')
  final DateTime expiresAt;

  Map<String, Object?> toJson() => _$TaskExamplePhotoLinkToJson(this);
}
