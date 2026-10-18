// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'answer_error.dart';
import 'visit_rejected_code.dart';

part 'visit_rejected.g.dart';

@JsonSerializable()
class VisitRejected {
  const VisitRejected({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
    this.errors,
  });

  factory VisitRejected.fromJson(Map<String, Object?> json) =>
      _$VisitRejectedFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final VisitRejectedCode code;
  final List<AnswerError>? errors;

  Map<String, Object?> toJson() => _$VisitRejectedToJson(this);
}
