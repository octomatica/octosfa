// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'sync_pull_streams_input.dart';

part 'sync_pull_request_input.g.dart';

@JsonSerializable()
class SyncPullRequestInput {
  const SyncPullRequestInput({required this.streams, this.team});

  factory SyncPullRequestInput.fromJson(Map<String, Object?> json) =>
      _$SyncPullRequestInputFromJson(json);

  final SyncPullStreamsInput streams;
  final bool? team;

  Map<String, Object?> toJson() => _$SyncPullRequestInputToJson(this);
}
