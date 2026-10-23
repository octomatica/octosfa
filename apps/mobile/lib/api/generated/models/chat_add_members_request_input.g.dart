// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_add_members_request_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatAddMembersRequestInput _$ChatAddMembersRequestInputFromJson(
  Map<String, dynamic> json,
) => ChatAddMembersRequestInput(
  userIds: (json['user_ids'] as List<dynamic>).map((e) => e as String).toList(),
);

Map<String, dynamic> _$ChatAddMembersRequestInputToJson(
  ChatAddMembersRequestInput instance,
) => <String, dynamic>{'user_ids': instance.userIds};
