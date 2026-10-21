// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'task_upload_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

TaskUploadInput _$TaskUploadInputFromJson(Map<String, dynamic> json) =>
    TaskUploadInput(
      assigneeId: json['assignee_id'] as String,
      outletId: json['outlet_id'] as String,
      dueDate: DateTime.parse(json['due_date'] as String),
      description: json['description'] as String,
      photoRequired: json['photo_required'] as bool,
      examplePhotoId: json['example_photo_id'] as String?,
    );

Map<String, dynamic> _$TaskUploadInputToJson(TaskUploadInput instance) =>
    <String, dynamic>{
      'assignee_id': instance.assigneeId,
      'outlet_id': instance.outletId,
      'due_date': instance.dueDate.toIso8601String(),
      'description': instance.description,
      'photo_required': instance.photoRequired,
      'example_photo_id': instance.examplePhotoId,
    };
