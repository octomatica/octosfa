import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/version.dart';

void main() {
  test('ADR-0145 p. 8: sfaVersion is the version of pubspec.yaml', () {
    final pubspec = File('pubspec.yaml').readAsStringSync();
    final version = RegExp(
      r'^version:\s*(\d+\.\d+\.\d+\+\d+)\s*$',
      multiLine: true,
    ).firstMatch(pubspec)?[1];
    expect(version, isNotNull);
    expect(
      sfaVersion,
      version,
      reason: 'a release changes lib/app/version.dart with pubspec.yaml',
    );
  });
}
