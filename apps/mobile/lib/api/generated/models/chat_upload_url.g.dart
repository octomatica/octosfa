// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_upload_url.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatUploadUrl _$ChatUploadUrlFromJson(Map<String, dynamic> json) =>
    ChatUploadUrl(
      uploaded: json['uploaded'] as bool,
      url: json['url'] as String?,
      headers: (json['headers'] as Map<String, dynamic>?)?.map(
        (k, e) => MapEntry(k, e as String),
      ),
      expiresAt: json['expires_at'] == null
          ? null
          : DateTime.parse(json['expires_at'] as String),
    );

Map<String, dynamic> _$ChatUploadUrlToJson(ChatUploadUrl instance) =>
    <String, dynamic>{
      'uploaded': instance.uploaded,
      'url': instance.url,
      'headers': instance.headers,
      'expires_at': instance.expiresAt?.toIso8601String(),
    };
