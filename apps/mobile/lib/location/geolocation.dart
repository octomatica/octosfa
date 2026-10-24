import 'dart:async';

import 'package:geolocator/geolocator.dart';

import '../data/visits.dart';

// The only entry to `geolocator` in the app (MVP plan, #53): every coordinate the app takes goes
// through [Geolocation], so a later location log (#53) has one place to hook into. An
// architecture test keeps other files from importing the plugin.

/// Answer of [Geolocation.current].
sealed class LocationResult {
  const LocationResult();
}

/// A measured position: where, how precise and when it was measured.
final class LocationFix extends LocationResult {
  const LocationFix(this.point, this.measuredAt);

  final GeoPoint point;
  final DateTime measuredAt;
}

/// Why there is no position. The visit goes on without coordinates (RFC-4 «Начало визита»).
enum LocationFailure {
  /// The worker did not allow location access, now or before.
  denied,

  /// Location is switched off on the phone.
  disabled,

  /// No answer from GPS in time.
  timeout,

  /// The platform failed otherwise.
  error,
}

final class LocationUnavailable extends LocationResult {
  const LocationUnavailable(this.reason);

  final LocationFailure reason;
}

/// Location access of the app.
enum LocationAccess {
  granted,

  /// Not asked yet, or refused once: the OS may still show its dialog.
  notGranted,

  /// Refused for good: only the phone settings can change it.
  refused,
}

/// What the wrapper needs from the platform: [GeolocatorPlatformLocation] in the app, fakes in
/// tests.
abstract interface class LocationPlatform {
  Future<bool> serviceEnabled();
  Future<LocationAccess> access();

  /// Asks for access «while using the app»; the OS shows its dialog at most once.
  Future<LocationAccess> requestAccess();

  /// The current position; throws [TimeoutException] after [timeLimit].
  Future<LocationFix> currentPosition(Duration timeLimit);
}

/// Current position of the phone with its accuracy and time, or why there is none.
class Geolocation {
  Geolocation(this._platform, {this.timeout = const Duration(seconds: 10)});

  final LocationPlatform _platform;

  /// How long GPS may take (RFC-4: 10 s); the permission dialog does not count.
  final Duration timeout;

  /// The position, waiting for GPS up to [timeout] (by default this wrapper's own, 10 s).
  Future<LocationResult> current({Duration? timeout}) async {
    final limit = timeout ?? this.timeout;
    try {
      if (!await _platform.serviceEnabled()) {
        return const LocationUnavailable(LocationFailure.disabled);
      }
      var access = await _platform.access();
      if (access == LocationAccess.notGranted) {
        access = await _platform.requestAccess();
      }
      if (access != LocationAccess.granted) {
        return const LocationUnavailable(LocationFailure.denied);
      }
      // The plugin's own limit, and ours in case the platform never answers.
      return await _platform
          .currentPosition(limit)
          .timeout(limit + const Duration(seconds: 1));
    } on TimeoutException {
      return const LocationUnavailable(LocationFailure.timeout);
    } on PermissionDeniedException {
      return const LocationUnavailable(LocationFailure.denied);
    } on LocationServiceDisabledException {
      return const LocationUnavailable(LocationFailure.disabled);
    } on Exception {
      return const LocationUnavailable(LocationFailure.error);
    }
  }
}

/// [LocationPlatform] over `geolocator`.
class GeolocatorPlatformLocation implements LocationPlatform {
  const GeolocatorPlatformLocation();

  @override
  Future<bool> serviceEnabled() => Geolocator.isLocationServiceEnabled();

  @override
  Future<LocationAccess> access() async =>
      _access(await Geolocator.checkPermission());

  @override
  Future<LocationAccess> requestAccess() async =>
      _access(await Geolocator.requestPermission());

  @override
  Future<LocationFix> currentPosition(Duration timeLimit) async {
    final p = await Geolocator.getCurrentPosition(
      locationSettings: LocationSettings(timeLimit: timeLimit),
    );
    return LocationFix(
      GeoPoint(p.latitude, p.longitude, p.accuracy),
      p.timestamp,
    );
  }

  static LocationAccess _access(LocationPermission p) => switch (p) {
    LocationPermission.whileInUse ||
    LocationPermission.always => LocationAccess.granted,
    LocationPermission.denied => LocationAccess.notGranted,
    LocationPermission.deniedForever ||
    LocationPermission.unableToDetermine => LocationAccess.refused,
  };
}

/// Opens the app's page of the phone's settings, where notifications are allowed again
/// (ADR-0119): the location plugin already does it on both OS, so no plugin of its own.
Future<void> openAppSettings() => Geolocator.openAppSettings();
