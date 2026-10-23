// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'chat_person.g.dart';

@JsonSerializable()
class ChatPerson {
  const ChatPerson({required this.id, required this.name});

  factory ChatPerson.fromJson(Map<String, Object?> json) =>
      _$ChatPersonFromJson(json);

  final String id;
  final String? name;

  Map<String, Object?> toJson() => _$ChatPersonToJson(this);
}
