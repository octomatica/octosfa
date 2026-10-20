// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'location_input.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

LocationInput _$LocationInputFromJson(Map<String, dynamic> json) =>
    LocationInput(
      latitude: json['latitude'] as num,
      longitude: json['longitude'] as num,
      accuracyM: json['accuracy_m'] as num?,
    );

Map<String, dynamic> _$LocationInputToJson(LocationInput instance) =>
    <String, dynamic>{
      'latitude': instance.latitude,
      'longitude': instance.longitude,
      'accuracy_m': instance.accuracyM,
    };
