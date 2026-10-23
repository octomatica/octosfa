// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'chat_details.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

ChatDetails _$ChatDetailsFromJson(Map<String, dynamic> json) => ChatDetails(
  id: json['id'] as String,
  kind: ChatKind.fromJson(json['kind'] as String),
  title: json['title'] as String?,
  peer: json['peer'] == null
      ? null
      : ChatPerson.fromJson(json['peer'] as Map<String, dynamic>),
  supervisor: json['supervisor'] == null
      ? null
      : ChatPerson.fromJson(json['supervisor'] as Map<String, dynamic>),
  lastSeq: (json['last_seq'] as num).toInt(),
  readSeq: (json['read_seq'] as num).toInt(),
  unreadCount: (json['unread_count'] as num).toInt(),
  lastMessage: json['last_message'] == null
      ? null
      : ChatMessagePreview.fromJson(
          json['last_message'] as Map<String, dynamic>,
        ),
  canWrite: json['can_write'] as bool,
  createdAt: DateTime.parse(json['created_at'] as String),
  members: (json['members'] as List<dynamic>)
      .map((e) => ChatMember.fromJson(e as Map<String, dynamic>))
      .toList(),
  canManage: json['can_manage'] as bool,
);

Map<String, dynamic> _$ChatDetailsToJson(ChatDetails instance) =>
    <String, dynamic>{
      'id': instance.id,
      'kind': _$ChatKindEnumMap[instance.kind]!,
      'title': instance.title,
      'peer': instance.peer,
      'supervisor': instance.supervisor,
      'last_seq': instance.lastSeq,
      'read_seq': instance.readSeq,
      'unread_count': instance.unreadCount,
      'last_message': instance.lastMessage,
      'can_write': instance.canWrite,
      'created_at': instance.createdAt.toIso8601String(),
      'members': instance.members,
      'can_manage': instance.canManage,
    };

const _$ChatKindEnumMap = {
  ChatKind.direct: 'direct',
  ChatKind.group: 'group',
  ChatKind.team: 'team',
  ChatKind.announcements: 'announcements',
  ChatKind.$unknown: r'$unknown',
};
