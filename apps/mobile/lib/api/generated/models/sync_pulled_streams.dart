// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_outlets_page.dart';

part 'sync_pulled_streams.g.dart';

@JsonSerializable()
class SyncPulledStreams {
  const SyncPulledStreams({required this.outlets});

  factory SyncPulledStreams.fromJson(Map<String, Object?> json) =>
      _$SyncPulledStreamsFromJson(json);

  final SyncOutletsPage? outlets;

  Map<String, Object?> toJson() => _$SyncPulledStreamsToJson(this);
}
