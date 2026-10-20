// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_cancel_reason.g.dart';

@JsonSerializable()
class SyncCancelReason {
  const SyncCancelReason({
    required this.key,
    required this.name,
    required this.active,
  });

  factory SyncCancelReason.fromJson(Map<String, Object?> json) =>
      _$SyncCancelReasonFromJson(json);

  final String key;
  final String name;
  final bool active;

  Map<String, Object?> toJson() => _$SyncCancelReasonToJson(this);
}
