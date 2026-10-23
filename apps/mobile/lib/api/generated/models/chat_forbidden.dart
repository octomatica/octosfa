// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'chat_forbidden_code.dart';

part 'chat_forbidden.g.dart';

@JsonSerializable()
class ChatForbidden {
  const ChatForbidden({
    required this.statusCode,
    required this.error,
    required this.message,
    this.code,
  });

  factory ChatForbidden.fromJson(Map<String, Object?> json) =>
      _$ChatForbiddenFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final ChatForbiddenCode? code;

  Map<String, Object?> toJson() => _$ChatForbiddenToJson(this);
}
