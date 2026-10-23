// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_contact.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatContact _$ChatContactFromJson(Map<String, dynamic> json) => ChatContact(
  id: json['id'] as String,
  name: json['name'] as String,
  role: ChatRole.fromJson(json['role'] as String),
);

Map<String, dynamic> _$ChatContactToJson(ChatContact instance) =>
    <String, dynamic>{
      'id': instance.id,
      'name': instance.name,
      'role': _$ChatRoleEnumMap[instance.role]!,
    };

const _$ChatRoleEnumMap = {
  ChatRole.projectAdmin: 'project_admin',
  ChatRole.supervisor: 'supervisor',
  ChatRole.fieldWorker: 'field_worker',
  ChatRole.$unknown: r'$unknown',
};
