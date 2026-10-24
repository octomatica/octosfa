import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

/// WCAG contrast ratio of two opaque colours.
double contrast(Color a, Color b) {
  double luminance(Color c) {
    double channel(double v) =>
        v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4).toDouble();
    return 0.2126 * channel(c.r) +
        0.7152 * channel(c.g) +
        0.0722 * channel(c.b);
  }

  final la = luminance(a);
  final lb = luminance(b);
  return (max(la, lb) + 0.05) / (min(la, lb) + 0.05);
}

void main() {
  for (final (name, c) in [
    ('light', SfaColors.light),
    ('dark', SfaColors.dark),
  ]) {
    group('$name theme: text contrast at least 7:1 (RFC-4 principle 5)', () {
      final texts = {
        'primary': c.textPrimary,
        'secondary': c.textSecondary,
        'success': c.success,
        'warning': c.warning,
        'error': c.error,
        'pending': c.pending,
        'accent': c.accent,
      };
      for (final background in {
        'background': c.background,
        'surface': c.surface,
      }.entries) {
        for (final text in texts.entries) {
          test('${text.key} on ${background.key}', () {
            expect(
              contrast(text.value, background.value),
              greaterThanOrEqualTo(7),
            );
          });
        }
      }
      final pairs = {
        'button text on accent': (c.onAccent, c.accent),
        'accent on accent container': (c.accent, c.accentContainer),
        'selected chip text': (c.onInverse, c.inverse),
        'unselected segment text': (c.textPrimary, c.surfaceMuted),
        'unselected tab': (c.onNavigation, c.navigation),
        'selected tab label': (c.navigationIndicator, c.navigation),
        'selected tab icon': (c.onNavigationIndicator, c.navigationIndicator),
      };
      for (final pair in pairs.entries) {
        test(pair.key, () {
          expect(
            contrast(pair.value.$1, pair.value.$2),
            greaterThanOrEqualTo(7),
          );
        });
      }
      test('the edge of a field at least 3:1 (WCAG 1.4.11)', () {
        expect(contrast(c.outline, c.surface), greaterThanOrEqualTo(3));
        expect(contrast(c.outline, c.background), greaterThanOrEqualTo(3));
      });
    });
  }

  test('camera text on the scrim, over a white picture: at least 7:1', () {
    final worst = Color.alphaBlend(SfaCameraColors.scrim, Colors.white);
    expect(
      contrast(SfaCameraColors.foreground, worst),
      greaterThanOrEqualTo(7),
    );
  });

  test('day map: the marker number and the attribution at least 7:1', () {
    for (final status in [
      SfaMapColors.notStarted,
      SfaMapColors.inProgress,
      SfaMapColors.completed,
      SfaMapColors.cancelled,
    ]) {
      expect(contrast(SfaMapColors.onMarker, status), greaterThanOrEqualTo(7));
    }
    final worst = Color.alphaBlend(SfaMapColors.scrim, Colors.black);
    expect(contrast(SfaMapColors.text, worst), greaterThanOrEqualTo(7));
    // In the dark theme: light text on a dark scrim, over the lightest tile.
    final worstDark = Color.alphaBlend(SfaMapColors.scrimDark, Colors.white);
    expect(contrast(SfaMapColors.textDark, worstDark), greaterThanOrEqualTo(7));
    expect(
      SfaMapColors.of(Brightness.dark).background,
      SfaMapColors.backgroundDark,
    );
    expect(SfaMapColors.of(Brightness.light).route, SfaMapColors.route);
  });

  test('every status has its own icon', () {
    final icons = SfaStatus.values.map((s) => s.icon).toSet();
    expect(icons, hasLength(SfaStatus.values.length));
    for (final s in SfaStatus.values) {
      expect(s.color(SfaColors.light), isNot(SfaColors.light.textPrimary));
    }
  });

  test('scales follow RFC-4', () {
    expect(
      [
        SfaTypeScale.caption,
        SfaTypeScale.small,
        SfaTypeScale.body,
        SfaTypeScale.title,
        SfaTypeScale.headline,
      ],
      [12, 14, 16, 20, 24],
    );
    expect(
      [
        SfaSpacing.xs,
        SfaSpacing.s,
        SfaSpacing.m,
        SfaSpacing.l,
        SfaSpacing.xl,
        SfaSpacing.xxl,
      ],
      [4, 8, 12, 16, 24, 32],
    );
    expect([SfaRadius.control, SfaRadius.card, SfaRadius.sheet], [12, 16, 24]);
    expect(SfaSize.minTouchTarget, greaterThanOrEqualTo(48));
    expect(SfaSize.listRow, greaterThanOrEqualTo(56));
    expect(SfaSize.bottomBar, 72);
  });

  test('themes carry the tokens; the theme extension interpolates', () {
    expect(SfaTheme.light().extension<SfaColors>(), SfaColors.light);
    expect(SfaTheme.dark().extension<SfaColors>(), SfaColors.dark);
    expect(SfaTheme.light().textTheme.bodyLarge?.fontSize, SfaTypeScale.body);
    expect(
      SfaColors.light.lerp(SfaColors.dark, 1).background,
      SfaColors.dark.background,
    );
    expect(SfaColors.light.lerp(null, 0.5), SfaColors.light);
    expect(
      SfaColors.light.copyWith(accent: SfaColors.dark.accent).accent,
      SfaColors.dark.accent,
    );
    expect(SfaColors.light.copyWith(), isA<SfaColors>());
    expect(
      SfaColors.light.lerp(SfaColors.dark, 1).navigationIndicator,
      SfaColors.dark.navigationIndicator,
    );
  });

  test('every button has the corners of RFC-4, none is a stadium', () {
    for (final theme in [SfaTheme.light(), SfaTheme.dark()]) {
      final styles = {
        'filled': theme.filledButtonTheme.style,
        'outlined': theme.outlinedButtonTheme.style,
        'text': theme.textButtonTheme.style,
      };
      for (final style in styles.entries) {
        final shape = style.value?.shape?.resolve({});
        expect(shape, isA<RoundedRectangleBorder>(), reason: style.key);
        expect(
          (shape! as RoundedRectangleBorder).borderRadius,
          BorderRadius.circular(SfaRadius.control),
          reason: style.key,
        );
        expect(
          style.value?.minimumSize?.resolve({})?.height,
          SfaSize.button,
          reason: style.key,
        );
      }
    }
  });

  testWidgets('dark theme follows the system setting', (tester) async {
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
    late SfaColors seen;
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        darkTheme: SfaTheme.dark(),
        home: Builder(
          builder: (context) {
            seen = SfaColors.of(context);
            return const SizedBox();
          },
        ),
      ),
    );
    expect(seen, SfaColors.dark);
  });
}
