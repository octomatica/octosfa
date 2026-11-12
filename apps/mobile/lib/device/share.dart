import 'dart:io';
import 'dart:typed_data';
import 'dart:ui';

import 'package:path_provider/path_provider.dart';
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

/// Writes [bytes] as the file [name] in [folder], removing whatever an earlier share left there:
/// at most one shared document stays on the phone (ADR-0141 p. 8).
Future<File> replaceSharedFile(
  Directory folder,
  Uint8List bytes,
  String name,
) async {
  if (await folder.exists()) await folder.delete(recursive: true);
  await folder.create(recursive: true);
  return File('${folder.path}/$name').writeAsBytes(bytes, flush: true);
}

/// [FileShare] through the share_plus plugin: the file goes to `shared/` of the app's temporary
/// directory (the cache, which the OS may clear) and is deleted once the sheet is closed; a file a
/// killed app left there goes with the next share. On Android the plugin copies it into its own
/// `cache/share_plus/`, which it empties on its next share.
class PluginFileShare implements FileShare {
  const PluginFileShare();

  @override
  Future<void> shareFile(
    Uint8List bytes, {
    required String name,
    required String mimeType,
    Rect? origin,
  }) async {
    final folder = Directory('${(await getTemporaryDirectory()).path}/shared');
    final file = await replaceSharedFile(folder, bytes, name);
    try {
      await SharePlus.instance.share(
        ShareParams(
          files: [XFile(file.path, mimeType: mimeType)],
          sharePositionOrigin: origin,
        ),
      );
    } finally {
      await file.delete().catchError((Object _) => file);
    }
  }
}
