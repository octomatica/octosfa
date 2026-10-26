import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:sfa/location/geolocation.dart';

import '../helpers/field_harness.dart';

class _Throwing extends FakeLocation {
  _Throwing(this.error);

  final Exception error;

  @override
  Future<LocationFix> currentPosition(Duration timeLimit) async => throw error;
}

void main() {
  Future<LocationResult> current(FakeLocation platform) =>
      Geolocation(platform).current(source: LocationSource.dayMap);

  test('a fix gives the point, its accuracy and the time of the fix', () async {
    final result = await current(FakeLocation());

    expect(result, isA<LocationFix>());
    final fix = result as LocationFix;
    expect(fix.point.latitude, 52.23);
    expect(fix.point.accuracyM, 8);
    expect(fix.measuredAt, DateTime.utc(2026, 10, 18, 9));
  });

  test('waits 10 s by default, or as long as the caller asks (Г3)', () async {
    final platform = FakeLocation();
    await Geolocation(platform).current(source: LocationSource.dayMap);
    expect(platform.timeLimit, const Duration(seconds: 10));
    await Geolocation(platform).current(
      source: LocationSource.dayMap,
      timeout: const Duration(seconds: 3),
    );
    expect(platform.timeLimit, const Duration(seconds: 3));
  });

  test(
    'access not asked yet: asks once «while using», then measures',
    () async {
      final platform = FakeLocation(
        granted: LocationAccess.notGranted,
        afterRequest: LocationAccess.granted,
      );

      expect(await current(platform), isA<LocationFix>());
      expect(platform.requests, 1);
    },
  );

  test('access refused in the dialog: no coordinates, no measuring', () async {
    final platform = FakeLocation(
      granted: LocationAccess.notGranted,
      afterRequest: LocationAccess.notGranted,
    );

    final result = await current(platform);

    expect((result as LocationUnavailable).reason, LocationFailure.denied);
    expect(platform.reads, 0);
  });

  test('access refused for good: the dialog is not shown again', () async {
    final platform = FakeLocation(granted: LocationAccess.refused);

    final result = await current(platform);

    expect((result as LocationUnavailable).reason, LocationFailure.denied);
    expect(platform.requests, 0);
  });

  test('location switched off on the phone', () async {
    final result = await current(FakeLocation(enabled: false));

    expect((result as LocationUnavailable).reason, LocationFailure.disabled);
  });

  test(
    'GPS silent: no coordinates once the time limit passes (S1-6)',
    () async {
      expect(Geolocation(FakeLocation()).timeout, const Duration(seconds: 10));
      final watch = Stopwatch()..start();

      final result = await Geolocation(
        FakeLocation(fix: null),
        timeout: const Duration(milliseconds: 50),
      ).current(source: LocationSource.dayMap);

      expect((result as LocationUnavailable).reason, LocationFailure.timeout);
      expect(watch.elapsed, lessThan(const Duration(seconds: 2)));
    },
  );

  test('errors of the plugin become a reason, not an exception', () async {
    for (final (error, reason) in [
      (const PermissionDeniedException('no'), LocationFailure.denied),
      (const LocationServiceDisabledException(), LocationFailure.disabled),
      (const SocketException('weird'), LocationFailure.error),
    ]) {
      final result = await current(_Throwing(error));
      expect((result as LocationUnavailable).reason, reason, reason: '$error');
    }
  });
}
