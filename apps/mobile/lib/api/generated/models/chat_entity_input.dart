// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_entity_kind_input.dart';

part 'chat_entity_input.g.dart';

/// A card of a message: an outlet, visit or task of the project
@JsonSerializable()
class ChatEntityInput {
  const ChatEntityInput({required this.kind, required this.id});

  factory ChatEntityInput.fromJson(Map<String, Object?> json) =>
      _$ChatEntityInputFromJson(json);

  final ChatEntityKindInput kind;
  final String id;

  Map<String, Object?> toJson() => _$ChatEntityInputToJson(this);
}
