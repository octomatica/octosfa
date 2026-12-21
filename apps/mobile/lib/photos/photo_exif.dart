import 'package:image/image.dart' as img;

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
