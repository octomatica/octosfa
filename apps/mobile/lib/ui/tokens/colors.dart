import 'package:flutter/material.dart';

/// Colour tokens of the mobile app (RFC-4 «Визуальный стиль мобилки»).
///
/// Screens never use raw colours: they read these through [SfaColors.of]. Text pairs keep a contrast
/// of at least 7:1 (AAA, RFC-4 principle 5); `test/ui/tokens_test.dart` checks it.
@immutable
class SfaColors extends ThemeExtension<SfaColors> {
  const SfaColors({
    required this.background,
    required this.surface,
    required this.border,
    required this.textPrimary,
    required this.textSecondary,
    required this.accent,
    required this.onAccent,
    required this.success,
    required this.warning,
    required this.error,
    required this.pending,
  });

  /// Light theme: the default, reads better outdoors.
  static const light = SfaColors(
    background: Color(0xFFF7F8FA),
    surface: Color(0xFFFFFFFF),
    border: Color(0xFFC9CED6),
    textPrimary: Color(0xFF14181F),
    textSecondary: Color(0xFF3B4350),
    accent: Color(0xFF0B4FA8),
    onAccent: Color(0xFFFFFFFF),
    success: Color(0xFF125C2B),
    warning: Color(0xFF6B4300),
    error: Color(0xFF9E1C1C),
    pending: Color(0xFF3F3D8F),
  );

  /// Dark theme: follows the system setting.
  static const dark = SfaColors(
    background: Color(0xFF101318),
    surface: Color(0xFF1A1E25),
    border: Color(0xFF444C59),
    textPrimary: Color(0xFFF2F4F7),
    textSecondary: Color(0xFFC5CBD4),
    accent: Color(0xFF9CC3FF),
    onAccent: Color(0xFF0A1A33),
    success: Color(0xFF8EE0A6),
    warning: Color(0xFFF5C977),
    error: Color(0xFFFFA8A3),
    pending: Color(0xFFC3C0FF),
  );

  final Color background;
  final Color surface;
  final Color border;
  final Color textPrimary;
  final Color textSecondary;

  /// The one brand accent.
  final Color accent;
  final Color onAccent;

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
    Color? border,
    Color? textPrimary,
    Color? textSecondary,
    Color? accent,
    Color? onAccent,
    Color? success,
    Color? warning,
    Color? error,
    Color? pending,
  }) => SfaColors(
    background: background ?? this.background,
    surface: surface ?? this.surface,
    border: border ?? this.border,
    textPrimary: textPrimary ?? this.textPrimary,
    textSecondary: textSecondary ?? this.textSecondary,
    accent: accent ?? this.accent,
    onAccent: onAccent ?? this.onAccent,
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
      border: mix(border, other.border),
      textPrimary: mix(textPrimary, other.textPrimary),
      textSecondary: mix(textSecondary, other.textSecondary),
      accent: mix(accent, other.accent),
      onAccent: mix(onAccent, other.onAccent),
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
