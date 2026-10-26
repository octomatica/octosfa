// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

import 'location_point_upload_input.dart';

part 'location_points_upload_input.g.dart';

@JsonSerializable()
class LocationPointsUploadInput {
  const LocationPointsUploadInput({required this.points});

  factory LocationPointsUploadInput.fromJson(Map<String, Object?> json) =>
      _$LocationPointsUploadInputFromJson(json);

  final List<LocationPointUploadInput> points;

  Map<String, Object?> toJson() => _$LocationPointsUploadInputToJson(this);
}
