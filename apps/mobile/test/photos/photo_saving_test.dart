import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:sfa/photos/photo_saving.dart';

import '../helpers/field_harness.dart';

/// ADR-0147 p. 5: the step «save» cuts the metadata out of a JPEG without decoding its pixels.
void main() {
  late Directory dir;

  setUp(() => dir = Directory.systemTemp.createTempSync('sfa_save_test'));
  tearDown(() => dir.deleteSync(recursive: true));

  String write(String name, List<int> bytes) =>
      (File('${dir.path}/$name')..writeAsBytesSync(bytes)).path;

  /// A JPEG of [jpeg] with the segment [marker] and [payload] right after its start of image.
  Uint8List withSegment(List<int> jpeg, int marker, List<int> payload) {
    final length = payload.length + 2;
    return Uint8List.fromList([
      ...jpeg.take(2),
      0xFF,
      marker,
      length >> 8,
      length & 0xFF,
      ...payload,
      ...jpeg.skip(2),
    ]);
  }

  bool contains(List<int> bytes, String text) =>
      String.fromCharCodes(bytes).contains(text);

  group('stripJpegMetadata', () {
    test('a JPEG with EXIF and GPS keeps its pixels and loses both', () {
      final jpeg = Uint8List.fromList(
        testJpeg(
          width: 80,
          height: 60,
          exif: true,
          takenAt: '2026:12:21 10:00:00',
        ),
      );
      expect(contains(jpeg, 'Exif'), isTrue);
      expect(img.decodeJpgExif(jpeg)!.gpsIfd.isEmpty, isFalse);

      final stripped = stripJpegMetadata(jpeg);

      expect(contains(stripped, 'Exif'), isFalse);
      final exif = img.decodeJpgExif(stripped);
      expect(exif == null || exif.isEmpty, isTrue);
      expect(exif?.gpsIfd.isEmpty ?? true, isTrue);
      final photo = img.decodeJpg(stripped)!;
      expect((photo.width, photo.height), (80, 60));
      final original = img.decodeJpg(jpeg)!;
      expect(photo.getPixel(10, 10), original.getPixel(10, 10));
    });

    test('a JPEG without EXIF stays the same', () {
      final jpeg = Uint8List.fromList(testJpeg());

      expect(stripJpegMetadata(jpeg), jpeg);
    });

    test(
      'XMP, IPTC, comments and the MPF index are cut, an ICC profile stays',
      () {
        var jpeg = Uint8List.fromList(testJpeg());
        jpeg = withSegment(
          jpeg,
          0xE1,
          'http://ns.adobe.com/xap/1.0/\x00<x:xmpmeta/>'.codeUnits,
        );
        jpeg = withSegment(jpeg, 0xED, 'Photoshop 3.0\x008BIM'.codeUnits);
        jpeg = withSegment(jpeg, 0xFE, 'Shot at Main St'.codeUnits);
        jpeg = withSegment(jpeg, 0xE2, 'MPF\x00index'.codeUnits);
        jpeg = withSegment(jpeg, 0xE2, 'ICC_PROFILE\x00profile'.codeUnits);

        final stripped = stripJpegMetadata(jpeg);

        for (final gone in ['xmpmeta', '8BIM', 'Main St', 'MPF']) {
          expect(contains(stripped, gone), isFalse, reason: gone);
        }
        expect(contains(stripped, 'ICC_PROFILE'), isTrue);
        expect(img.decodeJpg(stripped), isNotNull);
      },
    );

    test('whatever follows the end of the image is left out', () {
      final jpeg = Uint8List.fromList(testJpeg());
      final withTail = Uint8List.fromList([...jpeg, ...testJpeg(exif: true)]);

      expect(stripJpegMetadata(withTail), jpeg);
    });

    test('a progressive JPEG keeps all its scans', () {
      // Fill bytes and a second scan after the first one, as in a progressive JPEG.
      final jpeg = Uint8List.fromList(testJpeg());
      final eoi = jpeg.length - 2;
      final sos = [0xFF, 0xDA, 0x00, 0x08, 1, 1, 0, 0, 0x3F, 0];
      List<int> scans({required bool fill}) => [
        ...jpeg.sublist(0, eoi),
        if (fill) 0xFF,
        ...sos,
        0x12,
        0xFF,
        0x00,
        0x34,
        0xFF,
        0xD0,
        0x56,
        0xFF,
        0xD9,
      ];

      // The fill byte before a marker is dropped, everything else is kept.
      expect(
        stripJpegMetadata(Uint8List.fromList(scans(fill: true))),
        scans(fill: false),
      );
    });

    test('not a JPEG or a cut one fails', () {
      final jpeg = testJpeg();
      expect(
        () => stripJpegMetadata(Uint8List.fromList([1, 2, 3, 4])),
        throwsFormatException,
      );
      expect(
        () => stripJpegMetadata(
          Uint8List.fromList(jpeg.sublist(0, jpeg.length - 40)),
        ),
        throwsFormatException,
      );
      expect(
        () => stripJpegMetadata(Uint8List.fromList(jpeg.sublist(0, 30))),
        throwsFormatException,
      );
      expect(
        () => stripJpegMetadata(Uint8List.fromList([0xFF, 0xD8, 0x00, 0x00])),
        throwsFormatException,
      );
      expect(
        () => stripJpegMetadata(
          Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x01]),
        ),
        throwsFormatException,
      );
      expect(
        () => stripJpegMetadata(
          Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xE0, 0x10, 0x00, 0]),
        ),
        throwsFormatException,
      );
    });
  });

  group('savePhoto', () {
    test(
      'saves without EXIF and GPS, then deletes the source if asked',
      () async {
        final source = write(
          'shot.jpg',
          testJpeg(exif: true, takenAt: '2026:12:21 10:00:00'),
        );
        final target = '${dir.path}/photos/p1.jpg';

        await savePhoto(source, target, deleteSource: true);

        final saved = File(target).readAsBytesSync();
        final exif = img.decodeJpgExif(saved);
        expect(exif == null || exif.isEmpty, isTrue);
        expect(contains(saved, 'Exif'), isFalse);
        expect(File(source).existsSync(), isFalse);
        expect(File('$target.part').existsSync(), isFalse);
      },
    );

    test('keeps the source of a series (the camera shows it)', () async {
      final source = write('frame.jpg', testJpeg(exif: true));
      final target = '${dir.path}/photos/p2.jpg';

      savePhotoSync(source, target, deleteSource: false);

      expect(File(source).existsSync(), isTrue);
      expect(File(target).existsSync(), isTrue);
    });

    test('a broken file fails, keeps the source and writes nothing', () {
      final source = write('broken.jpg', [0xFF, 0xD8, 0xFF, 0xE0]);
      final target = '${dir.path}/photos/p3.jpg';

      expect(
        () => savePhotoSync(source, target, deleteSource: true),
        throwsFormatException,
      );
      expect(File(source).existsSync(), isTrue);
      expect(File(target).existsSync(), isFalse);
      expect(File('$target.part').existsSync(), isFalse);
    });

    test('a target that cannot be written leaves no partial file', () {
      final source = write('shot.jpg', testJpeg());
      // A directory in the way of the rename.
      final target = '${dir.path}/photos/p4.jpg';
      Directory(target).createSync(recursive: true);
      File('$target/inside').writeAsStringSync('x');

      expect(
        () => savePhotoSync(source, target, deleteSource: true),
        throwsA(isA<FileSystemException>()),
      );
      expect(File('$target.part').existsSync(), isFalse);
      expect(File(source).existsSync(), isTrue);
    });
  });
}
