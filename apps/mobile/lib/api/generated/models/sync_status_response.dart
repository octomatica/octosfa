// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_status_photos.dart';
import 'sync_status_rejection.dart';
import 'sync_status_visits.dart';

part 'sync_status_response.g.dart';

@JsonSerializable()
class SyncStatusResponse {
  const SyncStatusResponse({
    required this.serverTime,
    required this.windowDays,
    required this.visits,
    required this.photos,
    required this.rejections,
  });

  factory SyncStatusResponse.fromJson(Map<String, Object?> json) =>
      _$SyncStatusResponseFromJson(json);

  @JsonKey(name: 'server_time')
  final DateTime serverTime;
  @JsonKey(name: 'window_days')
  final int windowDays;
  final SyncStatusVisits visits;
  final SyncStatusPhotos photos;
  final List<SyncStatusRejection> rejections;

  Map<String, Object?> toJson() => _$SyncStatusResponseToJson(this);
}
