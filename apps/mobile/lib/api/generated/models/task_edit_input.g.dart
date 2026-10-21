// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'task_edit_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

TaskEditInput _$TaskEditInputFromJson(Map<String, dynamic> json) =>
    TaskEditInput(
      description: json['description'] as String?,
      dueDate: json['due_date'] == null
          ? null
          : DateTime.parse(json['due_date'] as String),
      status: json['status'] == null
          ? null
          : TaskEditInputStatus.fromJson(json['status'] as String),
    );

Map<String, dynamic> _$TaskEditInputToJson(TaskEditInput instance) =>
    <String, dynamic>{
      'description': instance.description,
      'due_date': instance.dueDate?.toIso8601String(),
      'status': _$TaskEditInputStatusEnumMap[instance.status],
    };

const _$TaskEditInputStatusEnumMap = {
  TaskEditInputStatus.cancelled: 'cancelled',
  TaskEditInputStatus.$unknown: r'$unknown',
};
