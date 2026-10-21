// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'task_example_photo_link.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

TaskExamplePhotoLink _$TaskExamplePhotoLinkFromJson(
  Map<String, dynamic> json,
) => TaskExamplePhotoLink(
  url: json['url'] as String,
  expiresAt: DateTime.parse(json['expires_at'] as String),
);

Map<String, dynamic> _$TaskExamplePhotoLinkToJson(
  TaskExamplePhotoLink instance,
) => <String, dynamic>{
  'url': instance.url,
  'expires_at': instance.expiresAt.toIso8601String(),
};
