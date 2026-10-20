// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_status_photos.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncStatusPhotos _$SyncStatusPhotosFromJson(Map<String, dynamic> json) =>
    SyncStatusPhotos(
      uploaded: (json['uploaded'] as num).toInt(),
      missing: (json['missing'] as num).toInt(),
    );

Map<String, dynamic> _$SyncStatusPhotosToJson(SyncStatusPhotos instance) =>
    <String, dynamic>{
      'uploaded': instance.uploaded,
      'missing': instance.missing,
    };
