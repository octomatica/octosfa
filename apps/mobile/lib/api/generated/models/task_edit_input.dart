// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'task_edit_input_status.dart';

part 'task_edit_input.g.dart';

@JsonSerializable()
class TaskEditInput {
  const TaskEditInput({this.description, this.dueDate, this.status});

  factory TaskEditInput.fromJson(Map<String, Object?> json) =>
      _$TaskEditInputFromJson(json);

  final String? description;
  @JsonKey(name: 'due_date')
  final DateTime? dueDate;
  final TaskEditInputStatus? status;

  Map<String, Object?> toJson() => _$TaskEditInputToJson(this);
}
