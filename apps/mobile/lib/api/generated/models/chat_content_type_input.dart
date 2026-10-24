// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

/// `image/jpeg` — a photo (up to 2 MB, compressed as a visit photo); PDF, XLSX, XLS, CSV — a file up to 20 MB (ADR-0104 п. 4)
@JsonEnum()
enum ChatContentTypeInput {
  /// Incorrect name has been replaced. Original name: `image/jpeg`.
  @JsonValue('image/jpeg')
  undefined0('image/jpeg'),

  /// Incorrect name has been replaced. Original name: `application/pdf`.
  @JsonValue('application/pdf')
  undefined1('application/pdf'),

  /// Incorrect name has been replaced. Original name: `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.
  @JsonValue(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  undefined2(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ),

  /// Incorrect name has been replaced. Original name: `application/vnd.ms-excel`.
  @JsonValue('application/vnd.ms-excel')
  undefined3('application/vnd.ms-excel'),

  /// Incorrect name has been replaced. Original name: `text/csv`.
  @JsonValue('text/csv')
  undefined4('text/csv'),

  /// Default value for all unparsed values, allows backward compatibility when adding new values on the backend.
  $unknown(null);

  const ChatContentTypeInput(this.json);

  factory ChatContentTypeInput.fromJson(String json) =>
      values.firstWhere((e) => e.json == json, orElse: () => $unknown);

  final String? json;

  @override
  String toString() => json?.toString() ?? super.toString();

  /// Returns all defined enum values excluding the $unknown value.
  static List<ChatContentTypeInput> get $valuesDefined =>
      values.where((value) => value != $unknown).toList();
}
