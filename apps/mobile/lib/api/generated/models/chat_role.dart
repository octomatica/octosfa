// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

/// Role of a person in the project
@JsonEnum()
enum ChatRole {
  @JsonValue('project_admin')
  projectAdmin('project_admin'),
  @JsonValue('supervisor')
  supervisor('supervisor'),
  @JsonValue('field_worker')
  fieldWorker('field_worker'),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const ChatRole(this.json);

  factory ChatRole.fromJson(String json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final String? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<ChatRole> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
