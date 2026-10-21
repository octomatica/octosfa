// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_task_status.dart';

part 'sync_task.g.dart';

@JsonSerializable()
class SyncTask {
  const SyncTask({
    required this.id,
    required this.assigneeId,
    required this.authorId,
    required this.outletId,
    required this.dueDate,
    required this.expiresAt,
    required this.description,
    required this.photoRequired,
    required this.status,
    required this.doneAt,
    required this.examplePhotoId,
    required this.examplePhotoUploaded,
  });

  factory SyncTask.fromJson(Map<String, Object?> json) =>
      _$SyncTaskFromJson(json);

  final String id;
  @JsonKey(name: 'assignee_id')
  final String assigneeId;
  @JsonKey(name: 'author_id')
  final String authorId;
  @JsonKey(name: 'outlet_id')
  final String outletId;
  @JsonKey(name: 'due_date')
  final String dueDate;
  @JsonKey(name: 'expires_at')
  final DateTime expiresAt;
  final String description;
  @JsonKey(name: 'photo_required')
  final bool photoRequired;
  final SyncTaskStatus status;
  @JsonKey(name: 'done_at')
  final DateTime? doneAt;
  @JsonKey(name: 'example_photo_id')
  final String? examplePhotoId;
  @JsonKey(name: 'example_photo_uploaded')
  final bool examplePhotoUploaded;

  Map<String, Object?> toJson() => _$SyncTaskToJson(this);
}
