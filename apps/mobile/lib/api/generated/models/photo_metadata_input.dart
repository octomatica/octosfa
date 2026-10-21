// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'location_input.dart';
import 'photo_metadata_input_source.dart';

part 'photo_metadata_input.g.dart';

@JsonSerializable()
class PhotoMetadataInput {
  const PhotoMetadataInput({
    required this.id,
    required this.takenAt,
    required this.source,
    this.questionKey,
    this.taskId,
    this.location,
  });

  factory PhotoMetadataInput.fromJson(Map<String, Object?> json) =>
      _$PhotoMetadataInputFromJson(json);

  final String id;
  @JsonKey(name: 'question_key')
  final String? questionKey;
  @JsonKey(name: 'task_id')
  final String? taskId;
  @JsonKey(name: 'taken_at')
  final DateTime takenAt;
  final LocationInput? location;
  final PhotoMetadataInputSource source;

  Map<String, Object?> toJson() => _$PhotoMetadataInputToJson(this);
}
