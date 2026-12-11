import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/package_resources.dart';

import '../helpers/package_resources.dart';

/// An asset key written out in `lib/`: a bare 'assets/...' resolves in the app's own build and fails
/// in the host's; a hardcoded 'packages/sfa/...' the other way round.
final bare = RegExp(r'''['"](assets|packages/sfa)/''');

/// Fonts and assets of OctoSFA in its own build (ADR-0145 p. 7); the host's build is checked by
/// `packages/embed_host` with the same [packageResourceTests].
void main() {
  test('the standalone build takes fonts and assets of the root package', () {
    expect(sfaEmbedded, isFalse);
    expect(sfaPackage, isNull);
    expect(sfaAsset('assets/fonts/OFL.txt'), 'assets/fonts/OFL.txt');
  });

  packageResourceTests();

  test('lib/ names assets only through SfaAssets', () {
    final offenders = <String>[];
    for (final f in Directory(
      'lib',
    ).listSync(recursive: true).whereType<File>()) {
      final path = f.path.replaceAll(r'\', '/');
      if (!path.endsWith('.dart') || path == 'lib/app/package_resources.dart') {
        continue;
      }
      final lines = f.readAsLinesSync();
      for (var i = 0; i < lines.length; i++) {
        final code = lines[i].trimLeft().startsWith('//') ? '' : lines[i];
        if (bare.hasMatch(code)) offenders.add('$path:${i + 1}');
      }
    }
    expect(offenders, isEmpty);
  });

  test('the check of bare keys catches both prefixes', () {
    expect(bare.hasMatch("load('assets/fonts/x.ttf')"), isTrue);
    expect(bare.hasMatch('load("packages/sfa/assets/fonts/x.ttf")'), isTrue);
    expect(bare.hasMatch("load('packages/other/x.ttf')"), isFalse);
  });

  test('every asset of SfaAssets is listed in pubspec.yaml', () {
    final pubspec = File('pubspec.yaml').readAsStringSync();
    for (final key in SfaAssets.all) {
      expect(pubspec, contains('- $key\n'));
    }
  });
}
