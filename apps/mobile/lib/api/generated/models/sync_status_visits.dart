// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_status_visits.g.dart';

@JsonSerializable()
class SyncStatusVisits {
  const SyncStatusVisits({
    required this.received,
    required this.lastReceivedAt,
    required this.cancelled,
    required this.corrected,
  });

  factory SyncStatusVisits.fromJson(Map<String, Object?> json) =>
      _$SyncStatusVisitsFromJson(json);

  final int received;
  @JsonKey(name: 'last_received_at')
  final DateTime? lastReceivedAt;
  final int cancelled;
  final int corrected;

  Map<String, Object?> toJson() => _$SyncStatusVisitsToJson(this);
}
