// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'location_point_upload_input.g.dart';

@JsonSerializable()
class LocationPointUploadInput {
  const LocationPointUploadInput({
    required this.id,
    required this.source,
    required this.lat,
    required this.lon,
    required this.accuracyM,
    required this.measuredAt,
    this.visitId,
  });

  factory LocationPointUploadInput.fromJson(Map<String, Object?> json) =>
      _$LocationPointUploadInputFromJson(json);

  final String id;
  final String source;
  final num lat;
  final num lon;
  @JsonKey(name: 'accuracy_m')
  final num accuracyM;

  /// RFC 3339 with an offset, e.g. 2026-10-17T10:31:00+02:00
  @JsonKey(name: 'measured_at')
  final String measuredAt;
  @JsonKey(name: 'visit_id')
  final String? visitId;

  Map<String, Object?> toJson() => _$LocationPointUploadInputToJson(this);
}
