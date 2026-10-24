import 'package:url_launcher/url_launcher.dart';

// Links the app hands to the phone: a file of the messenger opens in the app the phone has for it
// (ADR-0114 p. 3). With «Navigate» of the day map (lib/map/maps_launcher.dart), the only entries
// to `url_launcher`.

/// Opens a link outside the app.
abstract interface class LinkOpener {
  /// False when no app could open it.
  Future<bool> open(Uri link);
}

/// [LinkOpener] over `url_launcher`: the browser or the app for the file's type.
class PluginLinkOpener implements LinkOpener {
  const PluginLinkOpener();

  @override
  Future<bool> open(Uri link) async {
    try {
      return await launchUrl(link, mode: LaunchMode.externalApplication);
    } on Exception {
      return false;
    }
  }
}
