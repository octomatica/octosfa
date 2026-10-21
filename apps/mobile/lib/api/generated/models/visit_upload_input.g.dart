// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'visit_upload_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

VisitUploadInput _$VisitUploadInputFromJson(Map<String, dynamic> json) =>
    VisitUploadInput(
      outletId: json['outlet_id'] as String,
      configVersion: (json['config_version'] as num).toInt(),
      templateKey: json['template_key'] as String,
      revision: (json['revision'] as num).toInt(),
      startedAt: DateTime.parse(json['started_at'] as String),
      answers: (json['answers'] as List<dynamic>)
          .map((e) => AnswerInput.fromJson(e as Map<String, dynamic>))
          .toList(),
      photos: (json['photos'] as List<dynamic>)
          .map((e) => PhotoMetadataInput.fromJson(e as Map<String, dynamic>))
          .toList(),
      status: json['status'] == null
          ? null
          : VisitUploadInputStatus.fromJson(json['status'] as String),
      finishedAt: json['finished_at'] == null
          ? null
          : DateTime.parse(json['finished_at'] as String),
      start: json['start'] == null
          ? null
          : LocationInput.fromJson(json['start'] as Map<String, dynamic>),
      finish: json['finish'] == null
          ? null
          : LocationInput.fromJson(json['finish'] as Map<String, dynamic>),
      context: json['context'] == null
          ? null
          : VisitContextInput.fromJson(json['context'] as Map<String, dynamic>),
      cancelReason: json['cancel_reason'] as String?,
      cancelComment: json['cancel_comment'] as String?,
      cancelledAt: json['cancelled_at'] == null
          ? null
          : DateTime.parse(json['cancelled_at'] as String),
      correctedAt: json['corrected_at'] == null
          ? null
          : DateTime.parse(json['corrected_at'] as String),
      durationSeconds: (json['duration_seconds'] as num?)?.toInt(),
      taskResults: (json['task_results'] as List<dynamic>?)
          ?.map((e) => VisitTaskResultInput.fromJson(e as Map<String, dynamic>))
          .toList(),
    );

Map<String, dynamic> _$VisitUploadInputToJson(VisitUploadInput instance) =>
    <String, dynamic>{
      'outlet_id': instance.outletId,
      'config_version': instance.configVersion,
      'template_key': instance.templateKey,
      'revision': instance.revision,
      'status': _$VisitUploadInputStatusEnumMap[instance.status],
      'started_at': instance.startedAt.toIso8601String(),
      'finished_at': instance.finishedAt?.toIso8601String(),
      'start': instance.start,
      'finish': instance.finish,
      'answers': instance.answers,
      'photos': instance.photos,
      'context': instance.context,
      'cancel_reason': instance.cancelReason,
      'cancel_comment': instance.cancelComment,
      'cancelled_at': instance.cancelledAt?.toIso8601String(),
      'corrected_at': instance.correctedAt?.toIso8601String(),
      'duration_seconds': instance.durationSeconds,
      'task_results': instance.taskResults,
    };

const _$VisitUploadInputStatusEnumMap = {
  VisitUploadInputStatus.completed: 'completed',
  VisitUploadInputStatus.cancelled: 'cancelled',
  VisitUploadInputStatus.$unknown: r'$unknown',
};
