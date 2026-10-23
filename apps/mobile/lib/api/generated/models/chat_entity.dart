// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_entity_kind.dart';

part 'chat_entity.g.dart';

/// A card of a message: an outlet, visit or task of the project
@JsonSerializable()
class ChatEntity {
  const ChatEntity({required this.kind, required this.id});

  factory ChatEntity.fromJson(Map<String, Object?> json) =>
      _$ChatEntityFromJson(json);

  final ChatEntityKind kind;
  final String id;

  Map<String, Object?> toJson() => _$ChatEntityToJson(this);
}
