// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

@JsonEnum()
enum ChatRejectedCode {
  @JsonValue('conflict')
  conflict('conflict'),
  @JsonValue('invalid_reply')
  invalidReply('invalid_reply'),
  @JsonValue('invalid_entity')
  invalidEntity('invalid_entity'),
  @JsonValue('invalid_member')
  invalidMember('invalid_member'),
  @JsonValue('invalid_attachment')
  invalidAttachment('invalid_attachment'),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const ChatRejectedCode(this.json);

  factory ChatRejectedCode.fromJson(String json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final String? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<ChatRejectedCode> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
