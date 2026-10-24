// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_attachment_rejected.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatAttachmentRejected _$ChatAttachmentRejectedFromJson(
  Map<String, dynamic> json,
) => ChatAttachmentRejected(
  statusCode: (json['statusCode'] as num).toInt(),
  error: json['error'] as String,
  message: json['message'] as String,
  code: ChatAttachmentRejectedCode.fromJson(json['code'] as String),
);

Map<String, dynamic> _$ChatAttachmentRejectedToJson(
  ChatAttachmentRejected instance,
) => <String, dynamic>{
  'statusCode': instance.statusCode,
  'error': instance.error,
  'message': instance.message,
  'code': _$ChatAttachmentRejectedCodeEnumMap[instance.code]!,
};

const _$ChatAttachmentRejectedCodeEnumMap = {
  ChatAttachmentRejectedCode.conflict: 'conflict',
  ChatAttachmentRejectedCode.notUploaded: 'not_uploaded',
  ChatAttachmentRejectedCode.sizeMismatch: 'size_mismatch',
  ChatAttachmentRejectedCode.tooLarge: 'too_large',
  ChatAttachmentRejectedCode.$unknown: r'$unknown',
};
