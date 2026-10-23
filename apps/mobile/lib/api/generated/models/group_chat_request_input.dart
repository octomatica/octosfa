// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'group_chat_request_input.g.dart';

@JsonSerializable()
class GroupChatRequestInput {
  const GroupChatRequestInput({required this.title, required this.memberIds});

  factory GroupChatRequestInput.fromJson(Map<String, Object?> json) =>
      _$GroupChatRequestInputFromJson(json);

  final String title;
  @JsonKey(name: 'member_ids')
  final List<String> memberIds;

  Map<String, Object?> toJson() => _$GroupChatRequestInputToJson(this);
}
