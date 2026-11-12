import 'dart:typed_data';
import 'dart:ui';

import 'package:share_plus/share_plus.dart';

/// The share sheet of the OS: a messenger, mail or notes get the text.
abstract interface class TextShare {
  /// [origin]: where the sheet points from on an iPad (the button that opened it).
  Future<void> share(String text, {String? subject, Rect? origin});
}

/// [TextShare] through the share_plus plugin, the only file that imports it
/// (`test/architecture_test.dart`).
class PluginTextShare implements TextShare {
  const PluginTextShare();

  @override
  Future<void> share(String text, {String? subject, Rect? origin}) =>
      SharePlus.instance.share(
        ShareParams(text: text, subject: subject, sharePositionOrigin: origin),
      );
}

/// The share sheet of the OS with a file: print, save, mail or a messenger (the order PDF, spec
/// §14).
abstract interface class FileShare {
  /// [bytes] as the file [name] of [mimeType]; [origin] as of [TextShare.share].
  Future<void> shareFile(
    Uint8List bytes, {
    required String name,
    required String mimeType,
    Rect? origin,
  });
}

/// [FileShare] through the share_plus plugin: it writes the bytes to a temporary file of the app
/// and hands that to the sheet.
class PluginFileShare implements FileShare {
  const PluginFileShare();

  @override
  Future<void> shareFile(
    Uint8List bytes, {
    required String name,
    required String mimeType,
    Rect? origin,
  }) => SharePlus.instance.share(
    ShareParams(
      files: [XFile.fromData(bytes, mimeType: mimeType, name: name)],
      fileNameOverrides: [name],
      sharePositionOrigin: origin,
    ),
  );
}
