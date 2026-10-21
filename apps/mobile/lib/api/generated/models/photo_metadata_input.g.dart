// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'photo_metadata_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

PhotoMetadataInput _$PhotoMetadataInputFromJson(Map<String, dynamic> json) =>
    PhotoMetadataInput(
      id: json['id'] as String,
      takenAt: DateTime.parse(json['taken_at'] as String),
      source: PhotoMetadataInputSource.fromJson(json['source'] as String),
      questionKey: json['question_key'] as String?,
      taskId: json['task_id'] as String?,
      location: json['location'] == null
          ? null
          : LocationInput.fromJson(json['location'] as Map<String, dynamic>),
    );

Map<String, dynamic> _$PhotoMetadataInputToJson(PhotoMetadataInput instance) =>
    <String, dynamic>{
      'id': instance.id,
      'question_key': instance.questionKey,
      'task_id': instance.taskId,
      'taken_at': instance.takenAt.toIso8601String(),
      'location': instance.location,
      'source': _$PhotoMetadataInputSourceEnumMap[instance.source]!,
    };

const _$PhotoMetadataInputSourceEnumMap = {
  PhotoMetadataInputSource.camera: 'camera',
  PhotoMetadataInputSource.gallery: 'gallery',
  PhotoMetadataInputSource.$unknown: r'$unknown',
};
