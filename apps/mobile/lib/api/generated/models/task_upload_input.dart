// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'task_upload_input.g.dart';

@JsonSerializable()
class TaskUploadInput {
  const TaskUploadInput({
    required this.assigneeId,
    required this.outletId,
    required this.dueDate,
    required this.description,
    required this.photoRequired,
    this.examplePhotoId,
  });

  factory TaskUploadInput.fromJson(Map<String, Object?> json) =>
      _$TaskUploadInputFromJson(json);

  @JsonKey(name: 'assignee_id')
  final String assigneeId;
  @JsonKey(name: 'outlet_id')
  final String outletId;
  @JsonKey(name: 'due_date')
  final DateTime dueDate;
  final String description;
  @JsonKey(name: 'photo_required')
  final bool photoRequired;
  @JsonKey(name: 'example_photo_id')
  final String? examplePhotoId;

  Map<String, Object?> toJson() => _$TaskUploadInputToJson(this);
}
