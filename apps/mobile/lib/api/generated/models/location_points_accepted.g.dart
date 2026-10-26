// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'location_points_accepted.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

LocationPointsAccepted _$LocationPointsAcceptedFromJson(
  Map<String, dynamic> json,
) => LocationPointsAccepted(
  accepted: (json['accepted'] as num).toInt(),
  duplicates: (json['duplicates'] as num).toInt(),
  skipped: (json['skipped'] as num).toInt(),
);

Map<String, dynamic> _$LocationPointsAcceptedToJson(
  LocationPointsAccepted instance,
) => <String, dynamic>{
  'accepted': instance.accepted,
  'duplicates': instance.duplicates,
  'skipped': instance.skipped,
};
