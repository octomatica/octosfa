// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_role.dart';

part 'chat_contact.g.dart';

@JsonSerializable()
class ChatContact {
  const ChatContact({required this.id, required this.name, required this.role});

  factory ChatContact.fromJson(Map<String, Object?> json) =>
      _$ChatContactFromJson(json);

  final String id;
  final String name;
  final ChatRole role;

  Map<String, Object?> toJson() => _$ChatContactToJson(this);
}
