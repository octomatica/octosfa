import 'dart:io';
import 'dart:isolate';

import 'package:image/image.dart' as img;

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

final _exifTime = RegExp(r'^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$');
final _exifOffset = RegExp(r'^([+-])(\d{2}):(\d{2})$');

/// `DateTimeOriginal` of [exif] as a UTC time. EXIF keeps the camera's local time; its offset
/// comes from `OffsetTimeOriginal` when the camera wrote one, else the phone's own zone is
/// assumed. Null when there is no such tag or it is not a valid time.
DateTime? exifTakenAt(img.ExifData exif) {
  final time = _exifTime.firstMatch(
    exif.exifIfd['DateTimeOriginal']?.toString().trim() ?? '',
  );
  if (time == null) return null;
  final [y, mo, d, h, mi, s] = [
    for (var i = 1; i <= 6; i++) int.parse(time.group(i)!),
  ];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) {
    return null;
  }
  final offset = _exifOffset.firstMatch(
    exif.exifIfd['OffsetTimeOriginal']?.toString().trim() ?? '',
  );
  if (offset == null) return DateTime(y, mo, d, h, mi, s).toUtc();
  final minutes =
      (int.parse(offset.group(2)!) * 60 + int.parse(offset.group(3)!)) *
      (offset.group(1) == '-' ? -1 : 1);
  return DateTime.utc(y, mo, d, h, mi, s).subtract(Duration(minutes: minutes));
}
