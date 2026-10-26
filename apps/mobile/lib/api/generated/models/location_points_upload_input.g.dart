// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'location_points_upload_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

LocationPointsUploadInput _$LocationPointsUploadInputFromJson(
  Map<String, dynamic> json,
) => LocationPointsUploadInput(
  points: (json['points'] as List<dynamic>)
      .map((e) => LocationPointUploadInput.fromJson(e as Map<String, dynamic>))
      .toList(),
);

Map<String, dynamic> _$LocationPointsUploadInputToJson(
  LocationPointsUploadInput instance,
) => <String, dynamic>{'points': instance.points};
