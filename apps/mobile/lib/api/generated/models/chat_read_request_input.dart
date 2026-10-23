// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'chat_read_request_input.g.dart';

/// Read up to this number
@JsonSerializable()
class ChatReadRequestInput {
  const ChatReadRequestInput({required this.seq});

  factory ChatReadRequestInput.fromJson(Map<String, Object?> json) =>
      _$ChatReadRequestInputFromJson(json);

  final int seq;

  Map<String, Object?> toJson() => _$ChatReadRequestInputToJson(this);
}
