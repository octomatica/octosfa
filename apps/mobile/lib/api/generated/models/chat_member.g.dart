// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_member.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatMember _$ChatMemberFromJson(Map<String, dynamic> json) => ChatMember(
  id: json['id'] as String,
  name: json['name'] as String?,
  role: json['role'] == null ? null : ChatRole.fromJson(json['role'] as String),
  readSeq: (json['read_seq'] as num).toInt(),
  active: json['active'] as bool,
);

Map<String, dynamic> _$ChatMemberToJson(ChatMember instance) =>
    <String, dynamic>{
      'id': instance.id,
      'name': instance.name,
      'role': _$ChatRoleEnumMap[instance.role],
      'read_seq': instance.readSeq,
      'active': instance.active,
    };

const _$ChatRoleEnumMap = {
  ChatRole.projectAdmin: 'project_admin',
  ChatRole.supervisor: 'supervisor',
  ChatRole.fieldWorker: 'field_worker',
  ChatRole.$unknown: r'$unknown',
};
