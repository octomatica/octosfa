// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'answer_input.dart';
import 'location_input.dart';
import 'photo_metadata_input.dart';
import 'visit_context_input.dart';
import 'visit_task_result_input.dart';
import 'visit_upload_input_status.dart';

part 'visit_upload_input.g.dart';

@JsonSerializable()
class VisitUploadInput {
  const VisitUploadInput({
    required this.outletId,
    required this.configVersion,
    required this.templateKey,
    required this.revision,
    required this.startedAt,
    required this.answers,
    required this.photos,
    this.status,
    this.finishedAt,
    this.start,
    this.finish,
    this.context,
    this.cancelReason,
    this.cancelComment,
    this.cancelledAt,
    this.correctedAt,
    this.durationSeconds,
    this.taskResults,
  });

  factory VisitUploadInput.fromJson(Map<String, Object?> json) =>
      _$VisitUploadInputFromJson(json);

  @JsonKey(name: 'outlet_id')
  final String outletId;
  @JsonKey(name: 'config_version')
  final int configVersion;
  @JsonKey(name: 'template_key')
  final String templateKey;
  final int revision;
  final VisitUploadInputStatus? status;
  @JsonKey(name: 'started_at')
  final DateTime startedAt;
  @JsonKey(name: 'finished_at')
  final DateTime? finishedAt;
  final LocationInput? start;
  final LocationInput? finish;
  final List<AnswerInput> answers;
  final List<PhotoMetadataInput> photos;
  final VisitContextInput? context;
  @JsonKey(name: 'cancel_reason')
  final String? cancelReason;
  @JsonKey(name: 'cancel_comment')
  final String? cancelComment;
  @JsonKey(name: 'cancelled_at')
  final DateTime? cancelledAt;
  @JsonKey(name: 'corrected_at')
  final DateTime? correctedAt;
  @JsonKey(name: 'duration_seconds')
  final int? durationSeconds;
  @JsonKey(name: 'task_results')
  final List<VisitTaskResultInput>? taskResults;

  Map<String, Object?> toJson() => _$VisitUploadInputToJson(this);
}
