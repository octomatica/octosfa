// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'task_rejected.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

TaskRejected _$TaskRejectedFromJson(Map<String, dynamic> json) => TaskRejected(
  statusCode: (json['statusCode'] as num).toInt(),
  error: json['error'] as String,
  message: json['message'] as String,
  code: TaskRejectedCode.fromJson(json['code'] as String),
);

Map<String, dynamic> _$TaskRejectedToJson(TaskRejected instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$TaskRejectedCodeEnumMap[instance.code]!,
    };

const _$TaskRejectedCodeEnumMap = {
  TaskRejectedCode.conflict: 'conflict',
  TaskRejectedCode.taskClosed: 'task_closed',
  TaskRejectedCode.invalidAssignee: 'invalid_assignee',
  TaskRejectedCode.invalidOutlet: 'invalid_outlet',
  TaskRejectedCode.$unknown: r'$unknown',
};
