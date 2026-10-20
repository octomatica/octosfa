// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'db_key_input.g.dart';

@JsonSerializable()
class DbKeyInput {
  const DbKeyInput({required this.key});

  factory DbKeyInput.fromJson(Map<String, Object?> json) =>
      _$DbKeyInputFromJson(json);

  /// 256-bit key of the local database, 64 lowercase hex characters
  final String key;

  Map<String, Object?> toJson() => _$DbKeyInputToJson(this);
}
