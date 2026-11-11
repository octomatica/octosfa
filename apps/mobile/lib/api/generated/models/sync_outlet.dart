// coverage:ignore-file
// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, unused_import, invalid_annotation_target, unnecessary_import

import 'package:json_annotation/json_annotation.dart';

part 'sync_outlet.g.dart';

@JsonSerializable()
class SyncOutlet {
  const SyncOutlet({
    required this.id,
    required this.externalCode,
    required this.name,
    required this.publicName,
    required this.address,
    required this.city,
    required this.region,
    required this.chain,
    required this.channel,
    required this.latitude,
    required this.longitude,
    required this.geofenceRadiusM,
    required this.timezone,
    required this.attributes,
    required this.active,
    required this.own,
  });

  factory SyncOutlet.fromJson(Map<String, Object?> json) =>
      _$SyncOutletFromJson(json);

  final String id;
  @JsonKey(name: 'external_code')
  final String externalCode;
  final String name;
  @JsonKey(name: 'public_name')
  final String? publicName;
  final String? address;
  final String? city;
  final String? region;
  final String? chain;
  final String? channel;
  final num? latitude;
  final num? longitude;
  @JsonKey(name: 'geofence_radius_m')
  final int? geofenceRadiusM;
  final String timezone;
  final Map<String, String> attributes;
  final bool active;
  final bool own;

  Map<String, Object?> toJson() => _$SyncOutletToJson(this);
}
