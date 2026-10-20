// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_stream_cursor_input.g.dart';

@JsonSerializable()
class SyncStreamCursorInput {
  const SyncStreamCursorInput({this.cursor});

  factory SyncStreamCursorInput.fromJson(Map<String, Object?> json) =>
      _$SyncStreamCursorInputFromJson(json);

  final String? cursor;

  Map<String, Object?> toJson() => _$SyncStreamCursorInputToJson(this);
}
