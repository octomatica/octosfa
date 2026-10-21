// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'db_key.g.dart';

@JsonSerializable()
class DbKey {
  const DbKey({required this.key});

  factory DbKey.fromJson(Map<String, Object?> json) => _$DbKeyFromJson(json);

  /// 256-bit key of the local database, 64 lowercase hex characters
  final String key;

  Map<String, Object?> toJson() => _$DbKeyToJson(this);
}
