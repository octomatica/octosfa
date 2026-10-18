// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'photo_too_large_code.dart';

part 'photo_too_large.g.dart';

@JsonSerializable()
class PhotoTooLarge {
  const PhotoTooLarge({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
  });

  factory PhotoTooLarge.fromJson(Map<String, Object?> json) =>
      _$PhotoTooLargeFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final PhotoTooLargeCode code;

  Map<String, Object?> toJson() => _$PhotoTooLargeToJson(this);
}
