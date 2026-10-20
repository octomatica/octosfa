import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/map/maps_launcher.dart';

/// «Navigate» of the day map (RFC-4 «Карта дня»): the phone's maps app with the way to an outlet.
void main() {
  test('Android: geo: for any maps app, then Google Maps directions', () {
    final links = navigationLinks(
      52.23,
      21.01,
      'Big Market',
      TargetPlatform.android,
    );
    expect(links.map((l) => l.toString()), [
      'geo:52.23,21.01?q=52.23%2C21.01(Big%20Market)',
      'https://www.google.com/maps/dir/?api=1&destination=52.23%2C21.01',
    ]);
  });

  test('iOS: Apple Maps directions', () {
    final links = navigationLinks(
      52.23,
      21.01,
      'Big Market',
      TargetPlatform.iOS,
    );
    expect(links, hasLength(1));
    expect(links.single.host, 'maps.apple.com');
    expect(links.single.queryParameters, {
      'daddr': '52.23,21.01',
      'q': 'Big Market',
    });
  });

  test('another platform: Google Maps directions', () {
    expect(
      navigationLinks(1, 2, 'X', TargetPlatform.linux).single.host,
      'www.google.com',
    );
  });

  group('PluginMapsLauncher', () {
    tearDown(() => debugDefaultTargetPlatformOverride = null);

    test('tries the next link when one cannot be opened', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final tried = <String>[];
      final launcher = PluginMapsLauncher(
        launch: (link) async {
          tried.add(link.scheme);
          if (link.scheme == 'geo') {
            throw PlatformException(code: 'ACTIVITY_NOT_FOUND');
          }
          return true;
        },
      );
      expect(await launcher.navigate(52.23, 21.01, 'A'), isTrue);
      expect(tried, ['geo', 'https']);
    });

    test('false when no app opens any link', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      var tried = 0;
      final launcher = PluginMapsLauncher(
        launch: (_) async {
          tried++;
          return false;
        },
      );
      expect(await launcher.navigate(52.23, 21.01, 'A'), isFalse);
      expect(tried, 2);
    });
  });
}
