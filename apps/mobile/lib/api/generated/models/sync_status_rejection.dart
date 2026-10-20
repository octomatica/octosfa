// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_status_rejection.g.dart';

@JsonSerializable()
class SyncStatusRejection {
  const SyncStatusRejection({
    required this.visitId,
    required this.revision,
    required this.httpStatus,
    required this.code,
    required this.receivedAt,
  });

  factory SyncStatusRejection.fromJson(Map<String, Object?> json) =>
      _$SyncStatusRejectionFromJson(json);

  @JsonKey(name: 'visit_id')
  final String visitId;
  final int? revision;
  @JsonKey(name: 'http_status')
  final int httpStatus;
  final String code;
  @JsonKey(name: 'received_at')
  final DateTime receivedAt;

  Map<String, Object?> toJson() => _$SyncStatusRejectionToJson(this);
}
