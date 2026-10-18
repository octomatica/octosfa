// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'photo_upload_url.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

PhotoUploadUrl _$PhotoUploadUrlFromJson(Map<String, dynamic> json) =>
    PhotoUploadUrl(
      url: json['url'] as String,
      headers: Map<String, String>.from(json['headers'] as Map),
      expiresAt: DateTime.parse(json['expires_at'] as String),
    );

Map<String, dynamic> _$PhotoUploadUrlToJson(PhotoUploadUrl instance) =>
    <String, dynamic>{
      'url': instance.url,
      'headers': instance.headers,
      'expires_at': instance.expiresAt.toIso8601String(),
    };
