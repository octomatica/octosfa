import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:flutter_image_compress/flutter_image_compress.dart';
import 'package:image/image.dart' as img;
import 'package:photo_capture/photo_capture.dart';

import 'photo_exif.dart';
import 'photo_saving.dart';

/// Writes a JPEG copy of the HEIC/HEIF picture at `source` to `target` with the system codec,
/// keeping its EXIF; replaced in tests.
typedef HeifToJpeg = Future<void> Function(String source, String target);

/// What a picture picked from the gallery is, by its first bytes.
enum PickedFormat { jpeg, heif, other }

/// Turns a picture picked from the gallery into the photo the app keeps (ADR-0147 p. 7): JPEG,
/// fitted and encoded like a camera photo by the app's one [PhotoProcessingService], then saved
/// without metadata by [savePhoto]. Returns the time the picture was taken (`DateTimeOriginal`
/// of its EXIF, read before it is removed), null when it has none.
///
/// The picked copy and any intermediate JPEG are deleted whether or not the photo is saved:
/// the copy carries the EXIF with the GPS position (`requestFullMetadata`).
class PickedPhotoProcessor {
  PickedPhotoProcessor(
    this._processing, {
    required this.settings,
    HeifToJpeg? heifToJpeg,
  }) : _heifToJpeg = heifToJpeg ?? _systemHeifToJpeg;

  final PhotoProcessingService _processing;
  final PhotoCaptureSettings settings;
  final HeifToJpeg _heifToJpeg;

  Future<DateTime?> call(String picked, String target) async {
    final converted = '$picked.jpg';
    try {
      final format = await _formatOf(picked);
      final String jpeg;
      final DateTime? takenAt;
      switch (format) {
        case PickedFormat.jpeg:
          jpeg = picked;
          takenAt = await Isolate.run(() => jpegTakenAt(picked));
        case PickedFormat.heif:
          // `package:image` reads no EXIF of a HEIC: the date comes from the JPEG the system
          // codec writes with `keepExif` (P.3 checks on phones that it survives).
          await _heifToJpeg(picked, converted);
          jpeg = converted;
          takenAt = await Isolate.run(() => jpegTakenAt(converted));
        case PickedFormat.other:
          jpeg = converted;
          takenAt = await Isolate.run(() => reencodeAsJpeg(picked, converted));
      }
      await _processing.process(
        jpeg,
        // The picture's own EXIF orientation is baked in; no further turn.
        orientation: CaptureOrientation.portrait,
        limit: settings.sizeLimit,
        quality: settings.quality,
      );
      await savePhoto(jpeg, target, deleteSource: false);
      return takenAt;
    } finally {
      // With the temporary files the package's processing writes next to a photo: they carry
      // the EXIF of the gallery too.
      for (final path in [picked, converted]) {
        for (final file in [path, '$path.resized.jpg', '$path.processing']) {
          await _deleteQuietly(file);
        }
      }
    }
  }

  static Future<PickedFormat> _formatOf(String path) async {
    final file = await File(path).open();
    try {
      return pickedFormat(await file.read(12));
    } finally {
      await file.close();
    }
  }

  static Future<void> _deleteQuietly(String path) async {
    final file = File(path);
    if (await file.exists()) await file.delete();
  }

  static Future<void> _systemHeifToJpeg(String source, String target) async {
    final result = await FlutterImageCompress.compressAndGetFile(
      source,
      target,
      format: CompressFormat.jpeg,
      // The picker already shrank it; a large box keeps the size, processing fits it later.
      minWidth: 10000,
      minHeight: 10000,
      quality: 95,
      keepExif: true,
    );
    if (result == null) {
      throw FileSystemException('the system codec wrote no JPEG', source);
    }
  }
}

/// The format of a picture by its first 12 bytes: JPEG, HEIC/HEIF (an ISO media file, `ftyp`) or
/// anything else, which `package:image` decodes (PNG, WebP, GIF, BMP).
PickedFormat pickedFormat(Uint8List head) {
  if (head.length >= 3 &&
      head[0] == 0xFF &&
      head[1] == 0xD8 &&
      head[2] == 0xFF) {
    return PickedFormat.jpeg;
  }
  if (head.length >= 12 && String.fromCharCodes(head, 4, 8) == 'ftyp') {
    return PickedFormat.heif;
  }
  return PickedFormat.other;
}

/// `DateTimeOriginal` of the JPEG at [path] ([exifTakenAt]), read without decoding the pixels.
DateTime? jpegTakenAt(String path) {
  final exif = img.decodeJpgExif(File(path).readAsBytesSync());
  return exif == null ? null : exifTakenAt(exif);
}

/// Decodes the picture at [source] with `package:image` and writes it to [target] as a JPEG
/// upright by its EXIF orientation; returns its `DateTimeOriginal`. Throws [FormatException] when
/// it is not a picture `package:image` reads.
DateTime? reencodeAsJpeg(String source, String target) {
  final decoded = img.decodeImage(File(source).readAsBytesSync());
  if (decoded == null) throw FormatException('not an image: $source');
  final takenAt = exifTakenAt(decoded.exif);
  final upright = img.bakeOrientation(decoded)..exif = img.ExifData();
  File(target)
      .writeAsBytesSync(img.encodeJpg(upright, quality: 95), flush: true);
  return takenAt;
}
