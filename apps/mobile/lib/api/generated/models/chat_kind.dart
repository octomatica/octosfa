// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

/// `direct` — two people; `group` — made by a supervisor or the Project admin; `team` — a supervisor and their direct reports, kept by the server; `announcements` — every member, only the Project admin writes (ADR-0100 п. 3, 4)
@JsonEnum()
enum ChatKind {
  @JsonValue('direct')
  direct('direct'),
  @JsonValue('group')
  group('group'),
  @JsonValue('team')
  team('team'),
  @JsonValue('announcements')
  announcements('announcements'),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const ChatKind(this.json);

  factory ChatKind.fromJson(String json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final String? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<ChatKind> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
