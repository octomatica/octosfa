// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'photo_uploaded.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

PhotoUploaded _$PhotoUploadedFromJson(Map<String, dynamic> json) =>
    PhotoUploaded(
      photoId: json['photo_id'] as String,
      uploadedAt: DateTime.parse(json['uploaded_at'] as String),
      expiresAt: DateTime.parse(json['expires_at'] as String),
    );

Map<String, dynamic> _$PhotoUploadedToJson(PhotoUploaded instance) =>
    <String, dynamic>{
      'photo_id': instance.photoId,
      'uploaded_at': instance.uploadedAt.toIso8601String(),
      'expires_at': instance.expiresAt.toIso8601String(),
    };
