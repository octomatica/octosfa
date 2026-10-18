// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'photo_upload_complete_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

PhotoUploadCompleteInput _$PhotoUploadCompleteInputFromJson(
  Map<String, dynamic> json,
) => PhotoUploadCompleteInput(
  sizeBytes: (json['size_bytes'] as num).toInt(),
  sha256: json['sha256'] as String,
);

Map<String, dynamic> _$PhotoUploadCompleteInputToJson(
  PhotoUploadCompleteInput instance,
) => <String, dynamic>{
  'size_bytes': instance.sizeBytes,
  'sha256': instance.sha256,
};
