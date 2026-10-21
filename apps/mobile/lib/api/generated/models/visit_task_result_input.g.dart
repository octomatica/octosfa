// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'visit_task_result_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

VisitTaskResultInput _$VisitTaskResultInputFromJson(
  Map<String, dynamic> json,
) => VisitTaskResultInput(
  taskId: json['task_id'] as String,
  done: json['done'] as bool,
  comment: json['comment'] as String?,
);

Map<String, dynamic> _$VisitTaskResultInputToJson(
  VisitTaskResultInput instance,
) => <String, dynamic>{
  'task_id': instance.taskId,
  'done': instance.done,
  'comment': instance.comment,
};
