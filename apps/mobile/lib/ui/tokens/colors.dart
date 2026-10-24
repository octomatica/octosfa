import 'package:flutter/material.dart';

/// Colour tokens of the mobile app (RFC-4 «Визуальный стиль мобилки», ADR-0112).
///
/// Screens never use raw colours: they read these through [SfaColors.of]. Text pairs keep a contrast
/// of at least 7:1 (AAA, RFC-4 principle 5); `test/ui/tokens_test.dart` checks it.
@immutable
class SfaColors extends ThemeExtension<SfaColors> {
  const SfaColors({
    required this.background,
    required this.surface,
    required this.surfaceMuted,
    required this.border,
    required this.outline,
    required this.shadow,
    required this.textPrimary,
    required this.textSecondary,
    required this.accent,
    required this.onAccent,
    required this.accentContainer,
    required this.inverse,
    required this.onInverse,
    required this.navigation,
    required this.onNavigation,
    required this.navigationIndicator,
    required this.onNavigationIndicator,
    required this.success,
    required this.warning,
    required this.error,
    required this.pending,
  });

  /// Light theme: the default, reads better outdoors.
  static const light = SfaColors(
    background: Color(0xFFF4F5F9),
    surface: Color(0xFFFFFFFF),
    surfaceMuted: Color(0xFFECEDF3),
    border: Color(0xFFDADDE7),
    outline: Color(0xFF7A8099),
    shadow: Color(0x140E1230),
    textPrimary: Color(0xFF0E1230),
    textSecondary: Color(0xFF4A5068),
    accent: Color(0xFF3538D0),
    onAccent: Color(0xFFFFFFFF),
    accentContainer: Color(0xFFF1F1FE),
    inverse: Color(0xFF0E1230),
    onInverse: Color(0xFFFFFFFF),
    navigation: Color(0xFF0E1230),
    onNavigation: Color(0xFFC9CCE0),
    navigationIndicator: Color(0xFFFFFFFF),
    onNavigationIndicator: Color(0xFF0E1230),
    success: Color(0xFF125C2B),
    warning: Color(0xFF6B4300),
    error: Color(0xFF9E1C1C),
    pending: Color(0xFF3F3D8F),
  );

  /// Dark theme: follows the system setting. The background is the admin's (`#0B0D17`).
  static const dark = SfaColors(
    background: Color(0xFF0B0D17),
    surface: Color(0xFF161A2B),
    surfaceMuted: Color(0xFF1F2438),
    border: Color(0xFF2C3248),
    outline: Color(0xFF8087A0),
    shadow: Color(0x00000000),
    textPrimary: Color(0xFFF2F3F8),
    textSecondary: Color(0xFFB8BCD0),
    accent: Color(0xFFA9ABFB),
    onAccent: Color(0xFF0B0D17),
    accentContainer: Color(0xFF1C1F48),
    inverse: Color(0xFFF2F3F8),
    onInverse: Color(0xFF0B0D17),
    navigation: Color(0xFF1F2438),
    onNavigation: Color(0xFFB8BCD0),
    navigationIndicator: Color(0xFFA9ABFB),
    onNavigationIndicator: Color(0xFF0B0D17),
    success: Color(0xFF8EE0A6),
    warning: Color(0xFFF5C977),
    error: Color(0xFFFFA8A3),
    pending: Color(0xFFC3C0FF),
  );

  /// The screen behind the cards.
  final Color background;

  /// Cards, fields and sheets.
  final Color surface;

  /// Tracks of segments, unselected chips and round icon buttons.
  final Color surfaceMuted;

  /// Dividers: decoration only.
  final Color border;

  /// The edge of a field or an unselected chip: at least 3:1 to [surface] and [background].
  final Color outline;

  /// The soft shadow under cards in the light theme; none in the dark one.
  final Color shadow;
  final Color textPrimary;
  final Color textSecondary;

  /// The one brand accent: the blue of the icon (`#484BF2`) darkened to 7:1 under white text.
  final Color accent;
  final Color onAccent;

  /// Under [accent] text: an empty photo slot, a task badge, a tonal button.
  final Color accentContainer;

  /// Selected chips and segments, the round «open» button of a card.
  final Color inverse;
  final Color onInverse;

  /// The bottom navigation: the bar, its unselected items, the pill of the selected one.
  final Color navigation;
  final Color onNavigation;
  final Color navigationIndicator;
  final Color onNavigationIndicator;

  /// Status colours. A status is never shown by colour alone: see `SfaStatus` for its icon.
  final Color success;
  final Color warning;
  final Color error;

  /// «Waiting to be uploaded».
  final Color pending;

  static SfaColors of(BuildContext context) =>
      Theme.of(context).extension<SfaColors>()!;

  @override
  SfaColors copyWith({
    Color? background,
    Color? surface,
    Color? surfaceMuted,
    Color? border,
    Color? outline,
    Color? shadow,
    Color? textPrimary,
    Color? textSecondary,
    Color? accent,
    Color? onAccent,
    Color? accentContainer,
    Color? inverse,
    Color? onInverse,
    Color? navigation,
    Color? onNavigation,
    Color? navigationIndicator,
    Color? onNavigationIndicator,
    Color? success,
    Color? warning,
    Color? error,
    Color? pending,
  }) => SfaColors(
    background: background ?? this.background,
    surface: surface ?? this.surface,
    surfaceMuted: surfaceMuted ?? this.surfaceMuted,
    border: border ?? this.border,
    outline: outline ?? this.outline,
    shadow: shadow ?? this.shadow,
    textPrimary: textPrimary ?? this.textPrimary,
    textSecondary: textSecondary ?? this.textSecondary,
    accent: accent ?? this.accent,
    onAccent: onAccent ?? this.onAccent,
    accentContainer: accentContainer ?? this.accentContainer,
    inverse: inverse ?? this.inverse,
    onInverse: onInverse ?? this.onInverse,
    navigation: navigation ?? this.navigation,
    onNavigation: onNavigation ?? this.onNavigation,
    navigationIndicator: navigationIndicator ?? this.navigationIndicator,
    onNavigationIndicator: onNavigationIndicator ?? this.onNavigationIndicator,
    success: success ?? this.success,
    warning: warning ?? this.warning,
    error: error ?? this.error,
    pending: pending ?? this.pending,
  );

  @override
  SfaColors lerp(SfaColors? other, double t) {
    if (other == null) return this;
    Color mix(Color a, Color b) => Color.lerp(a, b, t)!;
    return SfaColors(
      background: mix(background, other.background),
      surface: mix(surface, other.surface),
      surfaceMuted: mix(surfaceMuted, other.surfaceMuted),
      border: mix(border, other.border),
      outline: mix(outline, other.outline),
      shadow: mix(shadow, other.shadow),
      textPrimary: mix(textPrimary, other.textPrimary),
      textSecondary: mix(textSecondary, other.textSecondary),
      accent: mix(accent, other.accent),
      onAccent: mix(onAccent, other.onAccent),
      accentContainer: mix(accentContainer, other.accentContainer),
      inverse: mix(inverse, other.inverse),
      onInverse: mix(onInverse, other.onInverse),
      navigation: mix(navigation, other.navigation),
      onNavigation: mix(onNavigation, other.onNavigation),
      navigationIndicator: mix(navigationIndicator, other.navigationIndicator),
      onNavigationIndicator: mix(
        onNavigationIndicator,
        other.onNavigationIndicator,
      ),
      success: mix(success, other.success),
      warning: mix(warning, other.warning),
      error: mix(error, other.error),
      pending: mix(pending, other.pending),
    );
  }
}

/// The camera is dark in both themes: the picture is what the worker looks at.
abstract final class SfaCameraColors {
  static const background = Color(0xFF000000);
  static const foreground = Color(0xFFFFFFFF);

  /// The shutter while it is busy, and its ring.
  static const muted = Color(0x8AFFFFFF);

  /// Under text laid over the picture, such as the count of kept shots: dark enough for 7:1
  /// even over a white shelf (`test/ui/tokens_test.dart`).
  static const scrim = Color(0xB3000000);
}

/// The day map (RFC-4 «Карта дня») is light in both themes: its base map is light. The status of a
/// marker is its colour and its icon (principle 5); the number on it is white, at least 7:1 on
/// every status colour (`test/ui/tokens_test.dart`).
abstract final class SfaMapColors {
  /// Where there are no tiles: no key, no network and no cache.
  static const background = Color(0xFFD5D9DE);

  static const notStarted = Color(0xFF3B4350);
  static const inProgress = Color(0xFF6B4300);
  static const completed = Color(0xFF125C2B);
  static const cancelled = Color(0xFF9E1C1C);

  /// The number on a marker and the ring around it.
  static const onMarker = Color(0xFFFFFFFF);

  /// The line through the planned outlets in order.
  static const route = Color(0xCC3B4350);

  /// The worker's own position: a blue dot with a white ring.
  static const position = Color(0xFF1A73E8);

  /// Under the attribution text.
  static const scrim = Color(0xD9FFFFFF);
  static const text = Color(0xFF14181F);

  /// The same in the dark theme, over the dark tiles (`alidade_smooth_dark`).
  static const backgroundDark = Color(0xFF2A2D33);
  static const routeDark = Color(0xCCC5CAD3);
  static const scrimDark = Color(0xD9000000);
  static const textDark = Color(0xFFE6E8EC);

  /// The base map, the route and the attribution follow the theme; the markers stay.
  static ({Color background, Color route, Color scrim, Color text}) of(
    Brightness brightness,
  ) => brightness == Brightness.dark
      ? (
          background: backgroundDark,
          route: routeDark,
          scrim: scrimDark,
          text: textDark,
        )
      : (background: background, route: route, scrim: scrim, text: text);
}
