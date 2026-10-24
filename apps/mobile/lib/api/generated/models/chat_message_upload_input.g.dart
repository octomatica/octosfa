// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_message_upload_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatMessageUploadInput _$ChatMessageUploadInputFromJson(
  Map<String, dynamic> json,
) => ChatMessageUploadInput(
  text: json['text'] as String,
  replyToId: json['reply_to_id'] as String?,
  entity: json['entity'] == null
      ? null
      : ChatEntityInput.fromJson(json['entity'] as Map<String, dynamic>),
  attachmentIds: (json['attachment_ids'] as List<dynamic>?)
      ?.map((e) => e as String)
      .toList(),
);

Map<String, dynamic> _$ChatMessageUploadInputToJson(
  ChatMessageUploadInput instance,
) => <String, dynamic>{
  'text': instance.text,
  'reply_to_id': instance.replyToId,
  'entity': instance.entity,
  'attachment_ids': instance.attachmentIds,
};
