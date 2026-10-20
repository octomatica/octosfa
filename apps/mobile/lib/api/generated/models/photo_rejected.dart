// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'photo_rejected_code.dart';

part 'photo_rejected.g.dart';

@JsonSerializable()
class PhotoRejected {
  const PhotoRejected({
    required this.statusCode,
    required this.error,
    required this.message,
    required this.code,
  });

  factory PhotoRejected.fromJson(Map<String, Object?> json) =>
      _$PhotoRejectedFromJson(json);

  final int statusCode;
  final String error;
  final String message;
  final PhotoRejectedCode code;

  Map<String, Object?> toJson() => _$PhotoRejectedToJson(this);
}
