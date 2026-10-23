// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'group_chat_request_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

GroupChatRequestInput _$GroupChatRequestInputFromJson(
  Map<String, dynamic> json,
) => GroupChatRequestInput(
  title: json['title'] as String,
  memberIds: (json['member_ids'] as List<dynamic>)
      .map((e) => e as String)
      .toList(),
);

Map<String, dynamic> _$GroupChatRequestInputToJson(
  GroupChatRequestInput instance,
) => <String, dynamic>{
  'title': instance.title,
  'member_ids': instance.memberIds,
};
