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
}
