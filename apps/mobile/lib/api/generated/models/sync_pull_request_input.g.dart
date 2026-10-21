// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_pull_request_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPullRequestInput _$SyncPullRequestInputFromJson(
  Map<String, dynamic> json,
) => SyncPullRequestInput(
  streams: SyncPullStreamsInput.fromJson(
    json['streams'] as Map<String, dynamic>,
  ),
  team: json['team'] as bool?,
);

Map<String, dynamic> _$SyncPullRequestInputToJson(
  SyncPullRequestInput instance,
) => <String, dynamic>{'streams': instance.streams, 'team': instance.team};
