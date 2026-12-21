import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:photo_capture/photo_capture.dart';
import 'package:sfa/photos/app_photos.dart';
import 'package:sfa/photos/picked_photos.dart';

import '../helpers/field_harness.dart';

/// The platform codec is not there in tests: the package's own Dart path does the work.
class _NoCodec implements PhotoResizer {
  const _NoCodec();

  @override
  Future<bool> resize(
    String path, {
    required PhotoSizeLimit limit,
    required int clockwiseDegrees,
    required int quality,
  }) async => false;
}

/// ADR-0147 p. 7, PC-5: a picture of the gallery becomes a JPEG photo like a camera one.
void main() {
  late Directory dir;
  late List<String> heifCalls;
  late PickedPhotoProcessor processor;

  setUp(() {
    dir = Directory.systemTemp.createTempSync('sfa_picked_test');
    heifCalls = [];
    processor = PickedPhotoProcessor(
      const PhotoProcessingServiceImpl(_NoCodec()),
      settings: photoSettings,
      // Stands for the system codec: a JPEG with the HEIC's date in its EXIF.
      heifToJpeg: (source, target) async {
        heifCalls.add(source);
        File(target).writeAsBytesSync(
          testJpeg(
            width: 400,
            height: 300,
            takenAt: '2026:12:20 09:15:00',
            offset: '+01:00',
          ),
        );
      },
    );
  });
  tearDown(() => dir.deleteSync(recursive: true));

  String picked(String name, List<int> bytes) =>
      (File('${dir.path}/$name')..writeAsBytesSync(bytes)).path;

  void expectStored(String target, {required (int, int) size}) {
    final bytes = File(target).readAsBytesSync();
    final exif = img.decodeJpgExif(bytes);
    expect(exif == null || exif.isEmpty, isTrue, reason: 'no EXIF, no GPS');
    expect(String.fromCharCodes(bytes).contains('Exif'), isFalse);
    final photo = img.decodeJpg(bytes)!;
    expect((photo.width, photo.height), size);
  }

  List<String> leftovers() => [
    for (final f in dir.listSync()) f.path.split('/').last,
  ];

  test('a JPEG keeps its shooting time, is fitted into 1600 px and loses its EXIF and GPS; '
      'the picked copy is gone', () async {
    final source = picked(
      'pick.jpg',
      testJpeg(
        width: 2400,
        height: 1800,
        exif: true,
        takenAt: '2026:10:01 08:00:00',
        offset: '-03:30',
      ),
    );
    final target = '${dir.path}/photos/p1.jpg';

    final takenAt = await processor(source, target);

    expect(takenAt, DateTime.utc(2026, 10, 1, 11, 30));
    // EXIF orientation 6 is baked in: the picture is portrait.
    expectStored(target, size: (1200, 1600));
    expect(leftovers(), ['photos']);
  });

  test('a JPEG without EXIF has no shooting time', () async {
    final source = picked('pick.jpg', testJpeg(width: 640, height: 480));
    final target = '${dir.path}/photos/p2.jpg';

    expect(await processor(source, target), isNull);
    expectStored(target, size: (640, 480));
  });

  test('a PNG becomes a JPEG; the intermediate JPEG is gone too', () async {
    final png = img.Image(width: 2000, height: 1000)
      ..clear(img.ColorRgb8(10, 200, 30));
    final source = picked('pick.png', img.encodePng(png));
    final target = '${dir.path}/photos/p3.jpg';

    expect(await processor(source, target), isNull);

    expectStored(target, size: (1600, 800));
    expect(leftovers(), ['photos']);
  });

  test('a WebP becomes a JPEG', () async {
    // A 1 × 1 lossless WebP: package:image decodes WebP but does not encode it.
    final webp = base64Decode(
      'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==',
    );
    final source = picked('pick.webp', webp);
    final target = '${dir.path}/photos/p8.jpg';

    expect(await processor(source, target), isNull);

    expectStored(target, size: (1, 1));
    expect(leftovers(), ['photos']);
  });

  test(
    'a HEIC goes through the system codec; its date comes from that JPEG',
    () async {
      final heic = [
        0,
        0,
        0,
        24,
        ...'ftypheic'.codeUnits,
        0,
        0,
        0,
        0,
        ...'mif1heic'.codeUnits,
      ];
      final source = picked('pick.heic', heic);
      final target = '${dir.path}/photos/p4.jpg';

      final takenAt = await processor(source, target);

      expect(heifCalls, [source]);
      expect(takenAt, DateTime.utc(2026, 12, 20, 8, 15));
      expectStored(target, size: (400, 300));
      expect(leftovers(), ['photos']);
    },
  );

  test(
    'a picture that cannot be read fails, and its copy is deleted all the same',
    () async {
      final source = picked('pick.bin', [1, 2, 3, 4, 5]);
      final target = '${dir.path}/photos/p5.jpg';

      await expectLater(processor(source, target), throwsFormatException);

      expect(File(target).existsSync(), isFalse);
      expect(leftovers(), isEmpty);
    },
  );

  test(
    'a failed HEIC conversion deletes the copy and the partial JPEG',
    () async {
      processor = PickedPhotoProcessor(
        const PhotoProcessingServiceImpl(_NoCodec()),
        settings: photoSettings,
        heifToJpeg: (source, target) async {
          File(target).writeAsBytesSync([0xFF, 0xD8]);
          throw const FileSystemException('codec failed');
        },
      );
      final source = picked('pick.heic', [
        0,
        0,
        0,
        24,
        ...'ftypheic'.codeUnits,
      ]);

      await expectLater(
        processor(source, '${dir.path}/photos/p6.jpg'),
        throwsA(isA<FileSystemException>()),
      );
      expect(leftovers(), isEmpty);
    },
  );

  test('pickedFormat by the first bytes', () {
    expect(pickedFormat(Uint8List.fromList(testJpeg())), PickedFormat.jpeg);
    expect(
      pickedFormat(Uint8List.fromList([0, 0, 0, 24, ...'ftypheix'.codeUnits])),
      PickedFormat.heif,
    );
    expect(
      pickedFormat(
        Uint8List.fromList(img.encodePng(img.Image(width: 1, height: 1))),
      ),
      PickedFormat.other,
    );
    expect(pickedFormat(Uint8List(0)), PickedFormat.other);
  });
}
