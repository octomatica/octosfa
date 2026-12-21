import 'dart:io';
import 'dart:isolate';

import 'package:image/image.dart' as img;

import 'photo_exif.dart';

export 'photo_exif.dart';

/// Longest side of a stored photo (RFC-1 «Фото», RFC-4: ~1600 px, ~300 KB).
const maxPhotoSide = 1600;
const _jpegQuality = 80;

/// Turns a camera shot or a gallery picture into the photo the app keeps (RFC-1 «Фото», S1-UI2):
/// turned upright by its EXIF orientation, scaled down to [maxPhotoSide] on the longest side,
/// saved as JPEG without any EXIF (coordinates and time live in the photo's metadata instead). The
/// file at [source] is deleted: the original is not kept.
///
/// Returns the EXIF time the picture was taken, read before the EXIF is removed: a gallery photo
/// keeps it with its source (RFC-4 «Фото»). Null when the file has none.
///
/// Runs in a background isolate, so the camera stays responsive.
Future<DateTime?> processPhoto(String source, String target) =>
    Isolate.run(() => processPhotoSync(source, target));

/// [processPhoto] in the calling isolate.
DateTime? processPhotoSync(String source, String target) {
  final shot = File(source);
  final decoded = img.decodeImage(shot.readAsBytesSync());
  if (decoded == null) {
    throw FormatException('not an image: $source');
  }
  final takenAt = exifTakenAt(decoded.exif);
  var photo = img.bakeOrientation(decoded);
  final longest = photo.width > photo.height ? photo.width : photo.height;
  if (longest > maxPhotoSide) {
    photo = photo.width >= photo.height
        ? img.copyResize(photo, width: maxPhotoSide)
        : img.copyResize(photo, height: maxPhotoSide);
  }
  photo.exif = img.ExifData();
  final out = File(target);
  out.parent.createSync(recursive: true);
  // Written next to the target, then renamed: a half-written file never takes the photo's name.
  final partial = File(
    '$target.part',
  )..writeAsBytesSync(img.encodeJpg(photo, quality: _jpegQuality), flush: true);
  partial.renameSync(out.path);
  shot.deleteSync();
  return takenAt;
}
