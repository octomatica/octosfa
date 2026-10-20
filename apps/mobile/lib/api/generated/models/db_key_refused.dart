// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'db_key_refused_code.dart';

part 'db_key_refused.g.dart';

/// db_key_not_found (404) — there is no key to give: delete the database. other_user (409) — the database holds data of another user whose copy is alive: keep it, that user must sign in
@JsonSerializable()
class DbKeyRefused {
  const DbKeyRefused({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
  });

  factory DbKeyRefused.fromJson(Map<String, Object?> json) =>
      _$DbKeyRefusedFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final DbKeyRefusedCode code;

  Map<String, Object?> toJson() => _$DbKeyRefusedToJson(this);
}
