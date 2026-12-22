import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:photo_capture/photo_capture.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/photos/app_photos.dart';
import 'package:sfa/photos/capture_journal.dart';

class _Camera implements CameraGateway {
  @override
  Future<CameraZoomRange> open({required CameraFlash flash}) async =>
      (min: 1.0, max: 1.0);

  @override
  CameraZoomRange get lensZoomRange => (min: 1.0, max: 1.0);

  @override
  Future<void> switchLens(double level) async {}

  @override
  Future<void> close() async {}

  @override
  Future<String> takePicture() async => '/cache/frame.jpg';

  @override
  Future<void> setFlash(CameraFlash flash) async {}

  @override
  Future<void> setZoom(double level) async {}

  @override
  Future<void> focusAt(Offset point) async {}

  @override
  Widget buildPreview() => const SizedBox();
}

class _Processing implements PhotoProcessingService {
  final limits = <(PhotoSizeLimit, int)>[];

  @override
  Future<String> process(
    String path, {
    required CaptureOrientation orientation,
    required PhotoSizeLimit limit,
    required int quality,
    DateTime? capturedAt,
  }) async {
    limits.add((limit, quality));
    return path;
  }
}

/// ADR-0147 p. 1, 6–8: one camera and one pipeline per app, 1600 px at quality 80, texts of the
/// app's language.
void main() {
  test('photos are 1600 px on both sides at quality 80', () {
    expect(
      photoSettings.sizeLimit,
      const PhotoSizeLimit(longSide: 1600, shortSide: 1600),
    );
    expect(photoSettings.quality, 80);
  });

  test('every text of the camera comes from the app in its language', () {
    final ru = photoCaptureStrings(lookupAppLocalizations(const Locale('ru')));
    final en = photoCaptureStrings(lookupAppLocalizations(const Locale('en')));

    expect(ru.done, 'Готово');
    expect(ru.flash, 'Вспышка');
    expect(en.openSettings, 'Settings');
    final ruTexts = [
      ru.captureFailed,
      ru.flash,
      ru.takePhoto,
      ru.done,
      ru.permissionDenied,
      ru.openSettings,
      ru.openFailed,
      ru.retry,
      ru.deletePhoto,
    ];
    expect(ruTexts.every((t) => RegExp('[А-Яа-я]').hasMatch(t)), isTrue);
  });

  testWidgets('the camera and the gallery share one processing service; the camera reads the '
      'language when it opens', (tester) async {
    final processing = _Processing();
    var language = const Locale('en');
    final photos = AppPhotos(
      journal: CaptureJournal(File('/nowhere/camera_frames')),
      strings: () => lookupAppLocalizations(language),
      processing: processing,
      camera: _Camera.new,
    );
    expect(photos.processing, same(processing));

    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () => photos.camera.takePhotos(
              context,
              settings: photoSettings,
              maxCount: 1,
            ),
            child: const Text('open'),
          ),
        ),
      ),
    );
    language = const Locale('ru');
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    expect(find.bySemanticsLabel('Сфотографировать'), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Сфотографировать'));
    await tester.pumpAndSettle();
    expect(processing.limits, [(photoSettings.sizeLimit, 80)]);
  });
}
