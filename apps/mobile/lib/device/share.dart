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
