import 'package:sfa_config/sfa_config.dart';
import 'package:test/test.dart';

// The same cases as `geofence` in apps/api (accept.test.ts, ADR-0040 п. 5): the phone warns exactly
// when the server marks the visit «outside the geofence».
const _lat = 52.23;
const _lon = 21.01;
double _north(num m) => _lat + m / 111195.08;

Template _template([Map<String, Object?>? gps]) => Template.fromJson({
  'key': 't',
  'title': 'T',
  'blocks': <Object?>[],
  'gps': ?gps,
});

Geofence? _at(num m, {int? outletRadius, Template? template}) => geofence(
  template: template ?? _template(),
  latitude: _north(m),
  longitude: _lon,
  outletLatitude: _lat,
  outletLongitude: _lon,
  outletRadiusM: outletRadius,
);

void main() {
  test('distanceMeters: haversine in metres', () {
    expect(distanceMeters(_lat, _lon, _lat, _lon), 0);
    expect(distanceMeters(_north(300), _lon, _lat, _lon), closeTo(300, 0.5));
    // Warsaw — Berlin, about 517 km.
    expect(distanceMeters(_lat, _lon, 52.52, 13.405) / 1000, closeTo(517, 5));
  });

  test('radius: outlet, then template, then 150 m; a distance equal to it is inside', () {
    final wide = _template({'required': true, 'radius_m': 200});
    final g = _at(120, outletRadius: 100, template: wide)!;
    expect((g.distanceM, g.radiusM, g.outside), (120, 100, true));
    final t = _at(
      180,
      template: _template({'required': false, 'radius_m': 200}),
    )!;
    expect((t.distanceM, t.radiusM, t.outside), (180, 200, false));
    expect(_at(160)!.outside, isTrue);
    final edge = _at(defaultGeofenceRadiusM)!;
    expect((edge.distanceM, edge.outside), (150, false));
  });

  test('no start or no outlet coordinates: no geofence', () {
    final t = _template();
    Geofence? of(double? lat, double? lon, double? oLat, double? oLon) =>
        geofence(
          template: t,
          latitude: lat,
          longitude: lon,
          outletLatitude: oLat,
          outletLongitude: oLon,
          outletRadiusM: 100,
        );
    expect(of(null, _lon, _lat, _lon), isNull);
    expect(of(_lat, null, _lat, _lon), isNull);
    expect(of(_lat, _lon, null, _lon), isNull);
    expect(of(_lat, _lon, _lat, null), isNull);
  });

  test('gpsRequired: only gps.required true', () {
    expect(gpsRequired(_template()), isFalse);
    expect(gpsRequired(_template({'required': false})), isFalse);
    expect(gpsRequired(_template({'required': true})), isTrue);
  });
}
