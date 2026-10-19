import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:sfa/photos/photo_processing.dart';

import '../helpers/field_harness.dart';

void main() {
  late Directory dir;

  setUp(() => dir = Directory.systemTemp.createTempSync('sfa_photo_test'));
  tearDown(() => dir.deleteSync(recursive: true));

  String shot(List<int> bytes) =>
      (File('${dir.path}/shot.jpg')..writeAsBytesSync(bytes)).path;

  test('S1-UI2: a large shot is turned upright, scaled to 1600 px, stored without EXIF; '
      'the original is gone', () async {
    final source = shot(testJpeg(width: 2400, height: 1800, exif: true));
    expect(
      img.decodeJpg(File(source).readAsBytesSync())!.exif.isEmpty,
      isFalse,
    );
    final target = '${dir.path}/photos/p1.jpg';

    await processPhoto(source, target);

    final stored = File(target);
    final photo = img.decodeJpg(stored.readAsBytesSync())!;
    // EXIF orientation 6: the camera held the phone upright, so the photo is portrait.
    expect((photo.width, photo.height), (1200, 1600));
    expect(photo.exif.isEmpty, isTrue);
    expect(stored.lengthSync(), lessThan(2 * 1024 * 1024));
    expect(File(source).existsSync(), isFalse);
    expect(File('$target.part').existsSync(), isFalse);
  });

  test('a small shot keeps its size', () async {
    final source = shot(testJpeg(width: 800, height: 600));
    final target = '${dir.path}/p2.jpg';

    processPhotoSync(source, target);

    final photo = img.decodeJpg(File(target).readAsBytesSync())!;
    expect((photo.width, photo.height), (800, 600));
  });

  test('a file that is not an image fails and keeps the shot', () {
    final source = shot([1, 2, 3]);

    expect(
      () => processPhotoSync(source, '${dir.path}/p3.jpg'),
      throwsFormatException,
    );
    expect(File(source).existsSync(), isTrue);
    expect(File('${dir.path}/p3.jpg').existsSync(), isFalse);
  });

  test(
    'the EXIF shooting time is read before the EXIF is removed (RFC-4 «Фото»)',
    () {
      final source = shot(
        testJpeg(takenAt: '2026:10:01 08:00:00', offset: '-03:30'),
      );
      final target = '${dir.path}/p4.jpg';

      final takenAt = processPhotoSync(source, target);

      expect(takenAt, DateTime.utc(2026, 10, 1, 11, 30));
      expect(
        img.decodeJpg(File(target).readAsBytesSync())!.exif.isEmpty,
        isTrue,
      );
    },
  );

  group('exifTakenAt', () {
    img.ExifData exif(String? time, [String? offset]) {
      final data = img.ExifData();
      if (time != null) {
        data.exifIfd['DateTimeOriginal'] = img.IfdValueAscii(time);
      }
      if (offset != null) {
        data.exifIfd['OffsetTimeOriginal'] = img.IfdValueAscii(offset);
      }
      return data;
    }

    test('with an offset it is exact', () {
      expect(
        exifTakenAt(exif('2026:10:01 08:00:00', '+02:00')),
        DateTime.utc(2026, 10, 1, 6),
      );
    });

    test('without one the phone zone is assumed', () {
      expect(
        exifTakenAt(exif('2026:10:01 08:00:00')),
        DateTime(2026, 10, 1, 8).toUtc(),
      );
      expect(
        exifTakenAt(exif('2026:10:01 08:00:00', 'junk')),
        DateTime(2026, 10, 1, 8).toUtc(),
      );
    });

    test('no tag or no valid time is none', () {
      expect(exifTakenAt(img.ExifData()), isNull);
      expect(exifTakenAt(exif('0000:00:00 00:00:00')), isNull);
      expect(exifTakenAt(exif('2026:10:01 25:00:00')), isNull);
      expect(exifTakenAt(exif('yesterday')), isNull);
    });
  });
}
