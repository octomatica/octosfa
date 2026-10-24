// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_attachment_upload_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatAttachmentUploadInput _$ChatAttachmentUploadInputFromJson(
  Map<String, dynamic> json,
) => ChatAttachmentUploadInput(
  contentType: ChatContentTypeInput.fromJson(json['content_type'] as String),
  sizeBytes: (json['size_bytes'] as num).toInt(),
  fileName: json['file_name'] as String,
);

Map<String, dynamic> _$ChatAttachmentUploadInputToJson(
  ChatAttachmentUploadInput instance,
) => <String, dynamic>{
  'content_type': _$ChatContentTypeInputEnumMap[instance.contentType]!,
  'size_bytes': instance.sizeBytes,
  'file_name': instance.fileName,
};

const _$ChatContentTypeInputEnumMap = {
  ChatContentTypeInput.undefined0: 'image/jpeg',
  ChatContentTypeInput.undefined1: 'application/pdf',
  ChatContentTypeInput.undefined2:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ChatContentTypeInput.undefined3: 'application/vnd.ms-excel',
  ChatContentTypeInput.undefined4: 'text/csv',
  ChatContentTypeInput.$unknown: r'$unknown',
};
