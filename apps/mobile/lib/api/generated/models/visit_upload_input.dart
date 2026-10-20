// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'answer_input.dart';
import 'location_input.dart';
import 'photo_metadata_input.dart';
import 'visit_context_input.dart';

part 'visit_upload_input.g.dart';

@JsonSerializable()
class VisitUploadInput {
  const VisitUploadInput({
    required this.outletId,
    required this.configVersion,
    required this.templateKey,
    required this.revision,
    required this.startedAt,
    required this.finishedAt,
    required this.answers,
    required this.photos,
    this.start,
    this.finish,
    this.context,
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
  @JsonKey(name: 'started_at')
  final DateTime startedAt;
  @JsonKey(name: 'finished_at')
  final DateTime finishedAt;
  final LocationInput? start;
  final LocationInput? finish;
  final List<AnswerInput> answers;
  final List<PhotoMetadataInput> photos;
  final VisitContextInput? context;

  Map<String, Object?> toJson() => _$VisitUploadInputToJson(this);
}
