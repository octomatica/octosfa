// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_pulled_streams.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncPulledStreams _$SyncPulledStreamsFromJson(Map<String, dynamic> json) =>
    SyncPulledStreams(
      outlets: json['outlets'] == null
          ? null
          : SyncOutletsPage.fromJson(json['outlets'] as Map<String, dynamic>),
    );

Map<String, dynamic> _$SyncPulledStreamsToJson(SyncPulledStreams instance) =>
    <String, dynamic>{'outlets': instance.outlets};
