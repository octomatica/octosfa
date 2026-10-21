// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'visit_task_result_input.g.dart';

@JsonSerializable()
class VisitTaskResultInput {
  const VisitTaskResultInput({
    required this.taskId,
    required this.done,
    this.comment,
  });

  factory VisitTaskResultInput.fromJson(Map<String, Object?> json) =>
      _$VisitTaskResultInputFromJson(json);

  @JsonKey(name: 'task_id')
  final String taskId;
  final bool done;
  final String? comment;

  Map<String, Object?> toJson() => _$VisitTaskResultInputToJson(this);
}
