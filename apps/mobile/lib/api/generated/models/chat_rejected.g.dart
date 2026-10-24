// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_rejected.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatRejected _$ChatRejectedFromJson(Map<String, dynamic> json) => ChatRejected(
  statusCode: (json['statusCode'] as num).toInt(),
  error: json['error'] as String,
  message: json['message'] as String,
  code: ChatRejectedCode.fromJson(json['code'] as String),
);

Map<String, dynamic> _$ChatRejectedToJson(ChatRejected instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$ChatRejectedCodeEnumMap[instance.code]!,
    };

const _$ChatRejectedCodeEnumMap = {
  ChatRejectedCode.conflict: 'conflict',
  ChatRejectedCode.invalidReply: 'invalid_reply',
  ChatRejectedCode.invalidEntity: 'invalid_entity',
  ChatRejectedCode.invalidMember: 'invalid_member',
  ChatRejectedCode.invalidAttachment: 'invalid_attachment',
  ChatRejectedCode.$unknown: r'$unknown',
};
