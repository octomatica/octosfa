// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_pull_streams_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPullStreamsInput _$SyncPullStreamsInputFromJson(
  Map<String, dynamic> json,
) => SyncPullStreamsInput(
  outlets: json['outlets'] == null
      ? null
      : SyncStreamCursorInput.fromJson(json['outlets'] as Map<String, dynamic>),
);

Map<String, dynamic> _$SyncPullStreamsInputToJson(
  SyncPullStreamsInput instance,
) => <String, dynamic>{'outlets': instance.outlets};
