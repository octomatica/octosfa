// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_attachment.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatAttachment _$ChatAttachmentFromJson(Map<String, dynamic> json) =>
    ChatAttachment(
      id: json['id'] as String,
      kind: ChatAttachmentKind.fromJson(json['kind'] as String),
      contentType: json['content_type'] as String,
      sizeBytes: (json['size_bytes'] as num).toInt(),
      fileName: json['file_name'] as String,
      deleted: json['deleted'] as bool,
      url: json['url'] as String?,
      previewUrl: json['preview_url'] as String?,
      linksExpireAt: json['links_expire_at'] == null
          ? null
          : DateTime.parse(json['links_expire_at'] as String),
    );

Map<String, dynamic> _$ChatAttachmentToJson(ChatAttachment instance) =>
    <String, dynamic>{
      'id': instance.id,
      'kind': _$ChatAttachmentKindEnumMap[instance.kind]!,
      'content_type': instance.contentType,
      'size_bytes': instance.sizeBytes,
      'file_name': instance.fileName,
      'deleted': instance.deleted,
      'url': instance.url,
      'preview_url': instance.previewUrl,
      'links_expire_at': instance.linksExpireAt?.toIso8601String(),
    };

const _$ChatAttachmentKindEnumMap = {
  ChatAttachmentKind.photo: 'photo',
  ChatAttachmentKind.file: 'file',
  ChatAttachmentKind.$unknown: r'$unknown',
};
