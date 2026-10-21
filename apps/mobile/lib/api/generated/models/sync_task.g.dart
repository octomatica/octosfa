// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_task.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncTask _$SyncTaskFromJson(Map<String, dynamic> json) => SyncTask(
  id: json['id'] as String,
  assigneeId: json['assignee_id'] as String,
  authorId: json['author_id'] as String,
  outletId: json['outlet_id'] as String,
  dueDate: json['due_date'] as String,
  expiresAt: DateTime.parse(json['expires_at'] as String),
  description: json['description'] as String,
  photoRequired: json['photo_required'] as bool,
  status: SyncTaskStatus.fromJson(json['status'] as String),
  doneAt: json['done_at'] == null
      ? null
      : DateTime.parse(json['done_at'] as String),
  examplePhotoId: json['example_photo_id'] as String?,
  examplePhotoUploaded: json['example_photo_uploaded'] as bool,
);

Map<String, dynamic> _$SyncTaskToJson(SyncTask instance) => <String, dynamic>{
  'id': instance.id,
  'assignee_id': instance.assigneeId,
  'author_id': instance.authorId,
  'outlet_id': instance.outletId,
  'due_date': instance.dueDate,
  'expires_at': instance.expiresAt.toIso8601String(),
  'description': instance.description,
  'photo_required': instance.photoRequired,
  'status': _$SyncTaskStatusEnumMap[instance.status]!,
  'done_at': instance.doneAt?.toIso8601String(),
  'example_photo_id': instance.examplePhotoId,
  'example_photo_uploaded': instance.examplePhotoUploaded,
};

const _$SyncTaskStatusEnumMap = {
  SyncTaskStatus.open: 'open',
  SyncTaskStatus.done: 'done',
  SyncTaskStatus.cancelled: 'cancelled',
  SyncTaskStatus.$unknown: r'$unknown',
};
