// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_role.dart';

part 'chat_member.g.dart';

@JsonSerializable()
class ChatMember {
  const ChatMember({
    required this.id,
    required this.name,
    required this.role,
    required this.readSeq,
    required this.active,
  });

  factory ChatMember.fromJson(Map<String, Object?> json) =>
      _$ChatMemberFromJson(json);

  final String id;
  final String? name;
  final ChatRole? role;
  @JsonKey(name: 'read_seq')
  final int readSeq;
  final bool active;

  Map<String, Object?> toJson() => _$ChatMemberToJson(this);
}
