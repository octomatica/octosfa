import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' show PlatformException;
import 'package:url_launcher/url_launcher.dart';

// One of two entries to `url_launcher` (the other is lib/device/links.dart): «Navigate» on the day
// map opens the phone's maps app with the way to an outlet (RFC-4 «Карта дня»). An architecture
// test keeps other files from importing the plugin.

/// Opens the phone's maps app with the way to a place.
abstract interface class MapsLauncher {
  /// False when no app could open it.
  Future<bool> navigate(double latitude, double longitude, String name);
}

/// The links «Navigate» tries in order on [platform]: on Android `geo:` — any maps app the worker
/// uses, then Google Maps directions on the web; on iOS Apple Maps directions.
List<Uri> navigationLinks(
  double latitude,
  double longitude,
  String name,
  TargetPlatform platform,
) {
  final at = '$latitude,$longitude';
  final google = Uri.https('www.google.com', '/maps/dir/', {
    'api': '1',
    'destination': at,
  });
  return switch (platform) {
    TargetPlatform.android => [
      Uri.parse('geo:$at?q=${Uri.encodeComponent('$at($name)')}'),
      google,
    ],
    TargetPlatform.iOS || TargetPlatform.macOS => [
      Uri.https('maps.apple.com', '/', {'daddr': at, 'q': name}),
    ],
    _ => [google],
  };
}

/// [MapsLauncher] over `url_launcher`. Opening a link needs no `<queries>` on Android 11+ and no
/// `LSApplicationQueriesSchemes` on iOS: the app does not ask in advance who can open it
/// (`canLaunchUrl`), it tries the next link when none could.
class PluginMapsLauncher implements MapsLauncher {
  const PluginMapsLauncher({this.launch = _launch});

  /// Opens one link outside the app; replaced in tests.
  final Future<bool> Function(Uri link) launch;

  static Future<bool> _launch(Uri link) =>
      launchUrl(link, mode: LaunchMode.externalApplication);

  @override
  Future<bool> navigate(double latitude, double longitude, String name) async {
    for (final link in navigationLinks(
      latitude,
      longitude,
      name,
      defaultTargetPlatform,
    )) {
      try {
        if (await launch(link)) return true;
      } on PlatformException {
        // No app for this link: try the next one.
      }
    }
    return false;
  }
}
