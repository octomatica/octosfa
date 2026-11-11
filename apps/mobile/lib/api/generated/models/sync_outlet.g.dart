// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'sync_outlet.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

SyncOutlet _$SyncOutletFromJson(Map<String, dynamic> json) => SyncOutlet(
  id: json['id'] as String,
  externalCode: json['external_code'] as String,
  name: json['name'] as String,
  publicName: json['public_name'] as String?,
  address: json['address'] as String?,
  city: json['city'] as String?,
  region: json['region'] as String?,
  chain: json['chain'] as String?,
  channel: json['channel'] as String?,
  latitude: json['latitude'] as num?,
  longitude: json['longitude'] as num?,
  geofenceRadiusM: (json['geofence_radius_m'] as num?)?.toInt(),
  timezone: json['timezone'] as String,
  attributes: Map<String, String>.from(json['attributes'] as Map),
  active: json['active'] as bool,
  own: json['own'] as bool,
);

Map<String, dynamic> _$SyncOutletToJson(SyncOutlet instance) =>
    <String, dynamic>{
      'id': instance.id,
      'external_code': instance.externalCode,
      'name': instance.name,
      'public_name': instance.publicName,
      'address': instance.address,
      'city': instance.city,
      'region': instance.region,
      'chain': instance.chain,
      'channel': instance.channel,
      'latitude': instance.latitude,
      'longitude': instance.longitude,
      'geofence_radius_m': instance.geofenceRadiusM,
      'timezone': instance.timezone,
      'attributes': instance.attributes,
      'active': instance.active,
      'own': instance.own,
    };
