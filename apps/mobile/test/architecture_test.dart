import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// Files of lib/ that import [package].
List<String> importersOf(String package) => [
  for (final f in Directory('lib').listSync(recursive: true).whereType<File>())
    if (f.path.endsWith('.dart') &&
        f.readAsStringSync().contains("import 'package:$package/"))
      f.path.replaceAll(r'\', '/'),
];

void main() {
  test('only the location wrapper uses geolocator (S1-UI1, #53)', () {
    expect(importersOf('geolocator'), ['lib/location/geolocation.dart']);
  });

  test('only the camera adapter uses the camera plugin', () {
    expect(importersOf('camera'), ['lib/photos/camera.dart']);
  });

  test('only the gallery adapter uses image_picker (RFC-4 «Фото»)', () {
    expect(importersOf('image_picker'), ['lib/photos/gallery.dart']);
    // image_picker reads the full metadata (the shooting time), which needs the library
    // permission on iOS.
    expect(
      File('ios/Runner/Info.plist').readAsStringSync(),
      contains('<key>NSPhotoLibraryUsageDescription</key>'),
    );
  });

  test('only the OS adapter uses workmanager (ADR-0022)', () {
    expect(importersOf('workmanager'), [
      'lib/background/os_background_tasks.dart',
    ]);
  });

  test('Info.plist has both location purpose strings (ITMS-90683)', () {
    // geolocator_apple links requestAlwaysAuthorization, so App Store
    // Connect wants the "always" key too; the plugin still asks only
    // "when in use" because that key is present.
    final plist = File('ios/Runner/Info.plist').readAsStringSync();
    for (final key in [
      'NSLocationWhenInUseUsageDescription',
      'NSLocationAlwaysAndWhenInUseUsageDescription',
    ]) {
      expect(plist, contains('<key>$key</key>'));
    }
    expect(
      plist,
      isNot(contains('<string>location</string>')),
      reason: 'no background location mode',
    );
  });

  test('the background task id is the one of Info.plist and AppDelegate', () {
    const id = 'io.octomatica.sfa.upload';
    expect(
      File('lib/background/background_tasks.dart').readAsStringSync(),
      contains("uploadTask = '$id'"),
    );
    expect(File('ios/Runner/Info.plist').readAsStringSync(), contains(id));
    expect(
      File('ios/Runner/AppDelegate.swift').readAsStringSync(),
      contains('registerBGProcessingTask(withIdentifier: "$id")'),
    );
  });

  test('no notification or foreground service permission from workmanager', () {
    final manifest = File('android/app/src/main/AndroidManifest.xml')
        .readAsStringSync();
    for (final permission in [
      'POST_NOTIFICATIONS',
      'FOREGROUND_SERVICE',
      'FOREGROUND_SERVICE_SHORT_SERVICE',
    ]) {
      expect(
        manifest,
        contains(
          '<uses-permission android:name="android.permission.$permission" '
          'tools:node="remove"/>',
        ),
      );
    }
  });
}
