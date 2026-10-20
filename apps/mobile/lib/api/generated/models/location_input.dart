// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'location_input.g.dart';

@JsonSerializable()
class LocationInput {
  const LocationInput({
    required this.latitude,
    required this.longitude,
    this.accuracyM,
  });

  factory LocationInput.fromJson(Map<String, Object?> json) =>
      _$LocationInputFromJson(json);

  final num latitude;
  final num longitude;
  @JsonKey(name: 'accuracy_m')
  final num? accuracyM;

  Map<String, Object?> toJson() => _$LocationInputToJson(this);
}
