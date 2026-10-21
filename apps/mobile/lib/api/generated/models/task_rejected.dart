// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'task_rejected_code.dart';

part 'task_rejected.g.dart';

@JsonSerializable()
class TaskRejected {
  const TaskRejected({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
  });

  factory TaskRejected.fromJson(Map<String, Object?> json) =>
      _$TaskRejectedFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final TaskRejectedCode code;

  Map<String, Object?> toJson() => _$TaskRejectedToJson(this);
}
