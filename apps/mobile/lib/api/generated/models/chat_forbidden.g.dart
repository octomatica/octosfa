// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_forbidden.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatForbidden _$ChatForbiddenFromJson(Map<String, dynamic> json) =>
    ChatForbidden(
      statusCode: (json['statusCode'] as num).toInt(),
      error: json['error'] as String,
      message: json['message'] as String,
      code: json['code'] == null
          ? null
          : ChatForbiddenCode.fromJson(json['code'] as String),
    );

Map<String, dynamic> _$ChatForbiddenToJson(ChatForbidden instance) =>
    <String, dynamic>{
      'statusCode': instance.statusCode,
      'error': instance.error,
      'message': instance.message,
      'code': _$ChatForbiddenCodeEnumMap[instance.code],
    };

const _$ChatForbiddenCodeEnumMap = {
  ChatForbiddenCode.messengerDisabled: 'messenger_disabled',
  ChatForbiddenCode.notAllowed: 'not_allowed',
  ChatForbiddenCode.readOnly: 'read_only',
  ChatForbiddenCode.$unknown: r'$unknown',
};
