// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_rejected_code.dart';

part 'chat_rejected.g.dart';

@JsonSerializable()
class ChatRejected {
  const ChatRejected({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
  });

  factory ChatRejected.fromJson(Map<String, Object?> json) =>
      _$ChatRejectedFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final ChatRejectedCode code;

  Map<String, Object?> toJson() => _$ChatRejectedToJson(this);
}
