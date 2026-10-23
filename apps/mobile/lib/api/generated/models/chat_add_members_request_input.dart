// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'chat_add_members_request_input.g.dart';

@JsonSerializable()
class ChatAddMembersRequestInput {
  const ChatAddMembersRequestInput({required this.userIds});

  factory ChatAddMembersRequestInput.fromJson(Map<String, Object?> json) =>
      _$ChatAddMembersRequestInputFromJson(json);

  @JsonKey(name: 'user_ids')
  final List<String> userIds;

  Map<String, Object?> toJson() => _$ChatAddMembersRequestInputToJson(this);
}
