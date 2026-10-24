import 'package:flutter/services.dart';

// Files of the messenger open from the app's own folder in the phone's app for their type, so no
// copy stays in Downloads (ADR-0114 p. 3). The other end is MainActivity of Android; iOS shows
// files by their link (lib/device/links.dart).

/// Opens a file of the app in another app of the phone.
abstract interface class FileOpener {
  /// False when no app could open it.
  Future<bool> open(String path, String contentType);
}

/// [FileOpener] over the app's channel: a content link with a read grant (Android).
class PlatformFileOpener implements FileOpener {
  const PlatformFileOpener();

  static const _channel = MethodChannel('io.octomatica.sfa/files');

  @override
  Future<bool> open(String path, String contentType) async {
    try {
      return await _channel.invokeMethod<bool>('open', {
            'path': path,
            'type': contentType,
          }) ??
          false;
    } on PlatformException {
      return false;
    } on MissingPluginException {
      return false;
    }
  }
}
