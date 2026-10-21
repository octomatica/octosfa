// Geofence of a visit start (RFC-2 `gps`, RFC-4 «Начало визита», ADR-0040 п. 5): the same radius
// order and distance as the server's `geofence` in apps/api, so the phone warns exactly when the
// server will mark the visit «outside the geofence».
import 'dart:math' as math;

import 'generated/visit_config.g.dart';

/// Geofence radius when neither the outlet nor the template has one (ADR-0040 п. 5, Г3).
const defaultGeofenceRadiusM = 150;

/// Mean Earth radius (IUGG), metres; the server uses the same.
const _earthRadiusM = 6371008.8;

/// Great-circle distance in metres between two points in degrees (haversine).
double distanceMeters(
  double latitudeA,
  double longitudeA,
  double latitudeB,
  double longitudeB,
) {
  const rad = math.pi / 180;
  final dLat = (latitudeB - latitudeA) * rad;
  final dLon = (longitudeB - longitudeA) * rad;
  final s1 = math.sin(dLat / 2);
  final s2 = math.sin(dLon / 2);
  final h =
      s1 * s1 + math.cos(latitudeA * rad) * math.cos(latitudeB * rad) * s2 * s2;
  return 2 * _earthRadiusM * math.asin(math.min(1, math.sqrt(h)));
}

/// The radius of the outlet, else of [template], else [defaultGeofenceRadiusM]: a hypermarket's
/// own zone is wider than the form's (Г3).
int geofenceRadius(Template template, int? outletRadiusM) =>
    outletRadiusM ?? template.gps?.radiusM ?? defaultGeofenceRadiusM;

/// Where the visit start is relative to the outlet.
class Geofence {
  const Geofence({required this.distanceM, required this.radiusM});

  /// Whole metres from the start to the outlet.
  final int distanceM;
  final int radiusM;

  bool get outside => distanceM > radiusM;
}

/// The start at ([latitude], [longitude]) against the outlet, or null without the coordinates of
/// either.
Geofence? geofence({
  required Template template,
  required double? latitude,
  required double? longitude,
  required double? outletLatitude,
  required double? outletLongitude,
  required int? outletRadiusM,
}) {
  if (latitude == null ||
      longitude == null ||
      outletLatitude == null ||
      outletLongitude == null) {
    return null;
  }
  return Geofence(
    distanceM: distanceMeters(
      latitude,
      longitude,
      outletLatitude,
      outletLongitude,
    ).round(),
    radiusM: geofenceRadius(template, outletRadiusM),
  );
}

/// The app waits for coordinates up to 10 s and warns outside the geofence only when the template
/// requires GPS (`gps.required`, Г3); otherwise it takes what comes at once and does not warn.
bool gpsRequired(Template template) => template.gps?.required ?? false;
