import 'dart:io';

import 'package:flutter/foundation.dart' show visibleForTesting;

/// Paths of camera frames still in the cache of `photo_capture` (ADR-0147 p. 4): a frame is
/// recorded at the shutter, before the package processes it, and forgotten once the app deleted
/// it. The frames carry their EXIF with the shooting date (RFC-4 «исходник не хранится»), and
/// a frame the app was killed on would stay in the cache for good: [cleanUp] at the next start
/// deletes what is left, with the temporary files of the package's processing next to it.
///
/// One path per line in a small file next to the photos directory; written synchronously and
/// flushed, so a path is on disk before the package touches the frame.
class CaptureJournal {
  CaptureJournal(
    this.file, {
    @visibleForTesting Future<void> Function(String path)? deleteFile,
  }) : _deleteFile = deleteFile ?? _deleteIfExists;

  final File file;
  final Future<void> Function(String path) _deleteFile;

  /// The files the package writes next to a frame while processing it: the copy of the system
  /// codec and the result before it is renamed over the frame.
  static List<String> filesOf(String frame) => [
    frame,
    '$frame.resized.jpg',
    '$frame.processing',
  ];

  /// Records [frame] right after the shutter.
  void record(String frame) =>
      file.writeAsStringSync('$frame\n', mode: FileMode.append, flush: true);

  /// The frames recorded and not forgotten, in order.
  List<String> read() {
    if (!file.existsSync()) return const [];
    return [
      for (final line in file.readAsLinesSync())
        if (line.isNotEmpty) line,
    ];
  }

  /// Deletes [frames] with their temporary files and forgets them.
  Future<void> delete(Iterable<String> frames) async {
    final gone = frames.toSet();
    for (final frame in gone) {
      await _deleteFiles(frame);
    }
    _keepOnly([
      for (final frame in read())
        if (!gone.contains(frame)) frame,
    ]);
  }

  /// Deletes every recorded frame with its temporary files: at start, when no camera is open.
  /// A file that cannot be deleted is reported to [onError] and kept for the next start; a frame
  /// recorded while this runs is kept too.
  Future<void> cleanUp({
    void Function(Object error, StackTrace stack)? onError,
  }) async {
    final deleted = <String>{};
    for (final frame in read()) {
      try {
        await _deleteFiles(frame);
        deleted.add(frame);
      } on FileSystemException catch (e, stack) {
        onError?.call(e, stack);
      }
    }
    _keepOnly([
      for (final frame in read())
        if (!deleted.contains(frame)) frame,
    ]);
  }

  void _keepOnly(List<String> frames) {
    if (frames.isEmpty) {
      if (file.existsSync()) file.deleteSync();
    } else {
      file.writeAsStringSync('${frames.join('\n')}\n', flush: true);
    }
  }

  Future<void> _deleteFiles(String frame) async {
    for (final path in filesOf(frame)) {
      await _deleteFile(path);
    }
  }

  static Future<void> _deleteIfExists(String path) async {
    final file = File(path);
    if (await file.exists()) await file.delete();
  }
}
