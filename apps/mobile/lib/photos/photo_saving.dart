import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

// The step «save» of ADR-0147 p. 5: `photo_capture` keeps the EXIF of a photo and stamps its
// shooting date, but the app stores and uploads photos without any (RFC-1 «Фото», RFC-4). The
// metadata segments are cut out of the JPEG as bytes, without decoding the pixels again.

/// Copies the JPEG at [source] to [target] without its metadata ([stripJpegMetadata]): written
/// next to [target], then renamed, so a half-written file never takes the photo's name. With
/// [deleteSource] the file at [source] is deleted once the photo is saved; a failure to save keeps
/// it. A source that cannot be deleted after the photo is saved does not fail the save: the photo
/// is there and its row is written.
///
/// Throws [FormatException] when [source] is not a whole JPEG, [FileSystemException] when it
/// cannot be read or [target] written. Runs in a background isolate.
Future<void> savePhoto(
  String source,
  String target, {
  required bool deleteSource,
}) => Isolate.run(
  () => savePhotoSync(source, target, deleteSource: deleteSource),
);

/// [savePhoto] in the calling isolate.
void savePhotoSync(String source, String target, {required bool deleteSource}) {
  final bytes = stripJpegMetadata(File(source).readAsBytesSync());
  final out = File(target);
  out.parent.createSync(recursive: true);
  final partial = File('$target.part');
  try {
    partial.writeAsBytesSync(bytes, flush: true);
    partial.renameSync(out.path);
  } catch (_) {
    if (partial.existsSync()) partial.deleteSync();
    rethrow;
  }
  if (deleteSource) {
    try {
      File(source).deleteSync();
    } on FileSystemException {
      // Saved all the same; the cache of the camera is cleared by the OS or the next start.
    }
  }
}

/// Start of image.
const _soi = 0xD8;

/// End of image.
const _eoi = 0xD9;

/// Start of scan: the compressed pixels follow.
const _sos = 0xDA;

/// APP1: EXIF (with the GPS position) and XMP.
const _app1 = 0xE1;

/// APP2: an ICC profile is kept; the MPF index of other pictures in the file is not.
const _app2 = 0xE2;

/// APP13: Photoshop IRB with IPTC.
const _app13 = 0xED;

/// A comment: free text of the camera or an editor.
const _com = 0xFE;

/// [jpeg] without its metadata: the APP1 (EXIF, XMP), APP13 (IPTC), comment and MPF segments are
/// left out, the other segments and the compressed pixels are copied as they are. Anything after
/// the end of the image (a second picture some phones append) is left out too.
///
/// Throws [FormatException] when [jpeg] is not a JPEG or ends before its end of image.
Uint8List stripJpegMetadata(Uint8List jpeg) {
  if (jpeg.length < 4 || jpeg[0] != 0xFF || jpeg[1] != _soi) {
    throw const FormatException('not a JPEG');
  }
  final out = BytesBuilder(copy: false)..add(Uint8List.sublistView(jpeg, 0, 2));
  var i = 2;
  while (true) {
    if (i + 1 >= jpeg.length || jpeg[i] != 0xFF) {
      throw FormatException('broken JPEG segment', jpeg, i);
    }
    final marker = jpeg[i + 1];
    if (marker == 0xFF) {
      i++; // Fill byte before a marker.
      continue;
    }
    if (marker == _eoi) {
      out.add(Uint8List.sublistView(jpeg, i, i + 2));
      return out.takeBytes();
    }
    if (marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
      // Markers without a length.
      out.add(Uint8List.sublistView(jpeg, i, i + 2));
      i += 2;
      continue;
    }
    if (i + 3 >= jpeg.length) {
      throw FormatException('JPEG ends inside a segment', jpeg, i);
    }
    final end = i + 2 + (jpeg[i + 2] << 8 | jpeg[i + 3]);
    if (end > jpeg.length || end < i + 4) {
      throw FormatException('JPEG segment out of bounds', jpeg, i);
    }
    if (marker == _sos) {
      // The scan runs to the next marker that is not a stuffed 0xFF or a restart marker; the
      // segments of a progressive JPEG follow it in the same loop.
      var j = end;
      while (j + 1 < jpeg.length &&
          !(jpeg[j] == 0xFF &&
              jpeg[j + 1] != 0x00 &&
              !(jpeg[j + 1] >= 0xD0 && jpeg[j + 1] <= 0xD7))) {
        j++;
      }
      if (j + 1 >= jpeg.length) {
        throw FormatException('JPEG ends inside its pixels', jpeg, i);
      }
      out.add(Uint8List.sublistView(jpeg, i, j));
      i = j;
      continue;
    }
    if (!_isMetadata(marker, jpeg, i + 4, end)) {
      out.add(Uint8List.sublistView(jpeg, i, end));
    }
    i = end;
  }
}

bool _isMetadata(int marker, Uint8List jpeg, int start, int end) =>
    marker == _app1 ||
    marker == _app13 ||
    marker == _com ||
    (marker == _app2 && _startsWith(jpeg, start, end, 'MPF\x00'));

bool _startsWith(Uint8List bytes, int start, int end, String text) {
  if (end - start < text.length) return false;
  for (var k = 0; k < text.length; k++) {
    if (bytes[start + k] != text.codeUnitAt(k)) return false;
  }
  return true;
}
