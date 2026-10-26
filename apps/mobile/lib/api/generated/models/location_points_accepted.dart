// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'location_points_accepted.g.dart';

@JsonSerializable()
class LocationPointsAccepted {
  const LocationPointsAccepted({
    required this.accepted,
    required this.duplicates,
    required this.skipped,
  });

  factory LocationPointsAccepted.fromJson(Map<String, Object?> json) =>
      _$LocationPointsAcceptedFromJson(json);

  final int accepted;
  final int duplicates;
  final int skipped;

  Map<String, Object?> toJson() => _$LocationPointsAcceptedToJson(this);
}
