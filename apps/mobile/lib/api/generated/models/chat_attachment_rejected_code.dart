// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

@JsonEnum()
enum ChatAttachmentRejectedCode {
  @JsonValue('conflict')
  conflict('conflict'),
  @JsonValue('not_uploaded')
  notUploaded('not_uploaded'),
  @JsonValue('size_mismatch')
  sizeMismatch('size_mismatch'),
  @JsonValue('too_large')
  tooLarge('too_large'),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const ChatAttachmentRejectedCode(this.json);

  factory ChatAttachmentRejectedCode.fromJson(String json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final String? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<ChatAttachmentRejectedCode> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
