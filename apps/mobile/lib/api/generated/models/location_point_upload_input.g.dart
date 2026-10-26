// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'location_point_upload_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

LocationPointUploadInput _$LocationPointUploadInputFromJson(
  Map<String, dynamic> json,
) => LocationPointUploadInput(
  id: json['id'] as String,
  source: json['source'] as String,
  lat: json['lat'] as num,
  lon: json['lon'] as num,
  accuracyM: json['accuracy_m'] as num,
  measuredAt: json['measured_at'] as String,
  visitId: json['visit_id'] as String?,
);

Map<String, dynamic> _$LocationPointUploadInputToJson(
  LocationPointUploadInput instance,
) => <String, dynamic>{
  'id': instance.id,
  'source': instance.source,
  'lat': instance.lat,
  'lon': instance.lon,
  'accuracy_m': instance.accuracyM,
  'measured_at': instance.measuredAt,
  'visit_id': instance.visitId,
};
