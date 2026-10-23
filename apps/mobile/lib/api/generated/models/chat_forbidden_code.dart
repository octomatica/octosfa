// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

@JsonEnum()
enum ChatForbiddenCode {
  @JsonValue('messenger_disabled')
  messengerDisabled('messenger_disabled'),
  @JsonValue('not_allowed')
  notAllowed('not_allowed'),
  @JsonValue('read_only')
  readOnly('read_only'),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const ChatForbiddenCode(this.json);

  factory ChatForbiddenCode.fromJson(String json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final String? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<ChatForbiddenCode> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
