import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/package_resources.dart';
import 'package:sfa/ui/icons/lucide.g.dart';
import 'package:sfa/ui/tokens/tokens.dart';

/// Icons of the app (ADR-0143): Lucide of the admin's version, taken only through [SfaIcons].
void main() {
  test(
    'screens take icons from SfaIcons, not Icons, CupertinoIcons or Lucide',
    () {
      final direct = RegExp(
        r'(?<![A-Za-z0-9_])(Icons|CupertinoIcons|Lucide)\.',
      );
      final offenders = <String>[];
      for (final f in Directory(
        'lib',
      ).listSync(recursive: true).whereType<File>()) {
        final path = f.path.replaceAll(r'\', '/');
        if (!path.endsWith('.dart') || path.startsWith('lib/ui/icons/')) {
          continue;
        }
        final lines = f.readAsLinesSync();
        for (var i = 0; i < lines.length; i++) {
          final code = lines[i].trimLeft().startsWith('//') ? '' : lines[i];
          if (direct.hasMatch(code)) offenders.add('$path:${i + 1}');
        }
      }
      expect(offenders, isEmpty);
    },
  );

  test('the Lucide font has the version of lucide-react in the admin', () {
    final admin = jsonDecode(File('../admin/package.json').readAsStringSync());
    final version = (admin['dependencies'] as Map)['lucide-react'];
    expect(
      lucideVersion,
      version,
      reason: 'run apps/mobile/tool/lucide.sh after the admin moves to another Lucide',
    );
  });

  test('the font file is the one the constants were generated from', () {
    final bytes = File('assets/fonts/Lucide.ttf').readAsBytesSync();
    expect(sha256.convert(bytes).toString(), lucideFontSha256);
    final pubspec = File('pubspec.yaml').readAsStringSync();
    expect(pubspec, contains('- family: Lucide'));
    expect(pubspec, contains('- asset: assets/fonts/Lucide.ttf'));
  });

  test('every generated glyph carries the font package of the build', () {
    // ADR-0145 p. 7: in a host app the font is `packages/sfa/Lucide`; tool/lucide.sh writes it.
    final generated = File('lib/ui/icons/lucide.g.dart').readAsStringSync();
    final glyphs = RegExp(r'IconData\(').allMatches(generated).length;
    expect(glyphs, greaterThan(1000));
    expect(
      RegExp(r'fontFamily: _f,\s*fontPackage: _p,?\s*\)')
          .allMatches(generated)
          .length,
      glyphs,
    );
    expect(generated, contains('static const _p = sfaPackage;'));
    expect(
      File('tool/lucide.sh').readAsStringSync(),
      contains('fontFamily: _f, fontPackage: _p'),
    );
    for (final icon in [SfaIcons.myDay, Lucide.aArrowDown, Lucide.zoomOut]) {
      expect(icon.fontPackage, sfaPackage);
    }
  });

  test('icons are glyphs of the Lucide font', () {
    for (final icon in [
      SfaIcons.myDay,
      SfaIcons.done,
      SfaIcons.next,
      SfaIcons.close,
    ]) {
      expect(icon.fontFamily, 'Lucide');
    }
    // Statuses come with Lucide icons too (RFC-4 principle 5).
    for (final status in SfaStatus.values) {
      expect(status.icon.fontFamily, 'Lucide');
    }
  });

  test(
    'menu buttons and dropdowns draw a Lucide icon, not their Material default',
    () {
      for (final f in Directory(
        'lib',
      ).listSync(recursive: true).whereType<File>()) {
        final text = f.readAsStringSync();
        expect(
          RegExp(r'PopupMenuButton<\w+>\(\s*icon: Icon\(SfaIcons\.more\(')
              .allMatches(text)
              .length,
          RegExp(r'PopupMenuButton<').allMatches(text).length,
          reason: f.path,
        );
        expect(
          RegExp(
            r'DropdownButtonFormField<\w+>\([^;]*?icon: const Icon\(SfaIcons\.expand\)',
            dotAll: true,
          ).allMatches(text).length,
          RegExp(r'DropdownButtonFormField<').allMatches(text).length,
          reason: f.path,
        );
      }
    },
  );

  test('share and back are drawn as each platform draws them', () {
    expect(SfaIcons.share(TargetPlatform.iOS), Lucide.share);
    expect(SfaIcons.share(TargetPlatform.android), Lucide.share2);
    expect(SfaIcons.back(TargetPlatform.iOS), Lucide.chevronLeft);
    expect(SfaIcons.back(TargetPlatform.android), Lucide.arrowLeft);
    expect(SfaIcons.more(TargetPlatform.iOS), Lucide.ellipsis);
    expect(SfaIcons.more(TargetPlatform.android), Lucide.ellipsisVertical);
  });

  for (final platform in [TargetPlatform.android, TargetPlatform.iOS]) {
    testWidgets('back and close of the app bar are Lucide ($platform)', (
      tester,
    ) async {
      final navigator = GlobalKey<NavigatorState>();
      await tester.pumpWidget(
        MaterialApp(
          navigatorKey: navigator,
          theme:
              (platform == TargetPlatform.iOS
                      ? SfaTheme.dark()
                      : SfaTheme.light())
                  .copyWith(platform: platform),
          home: const Scaffold(),
        ),
      );
      navigator.currentState!.push(
        MaterialPageRoute<void>(
          builder: (_) => Scaffold(appBar: AppBar(title: const Text('x'))),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byIcon(SfaIcons.back(platform)), findsOneWidget);
      navigator.currentState!.push(
        MaterialPageRoute<void>(
          fullscreenDialog: true,
          builder: (_) => Scaffold(appBar: AppBar(title: const Text('y'))),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byIcon(SfaIcons.close), findsOneWidget);
    });
  }
}
