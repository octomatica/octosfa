import 'package:flutter/material.dart';

import 'colors.dart';
import 'dimensions.dart';
import 'typography.dart';

/// Material 3 themes built only from the tokens.
abstract final class SfaTheme {
  static ThemeData light() => _build(SfaColors.light, Brightness.light);

  static ThemeData dark() => _build(SfaColors.dark, Brightness.dark);

  static ThemeData _build(SfaColors c, Brightness brightness) {
    final scheme = ColorScheme(
      brightness: brightness,
      primary: c.accent,
      onPrimary: c.onAccent,
      secondary: c.accent,
      onSecondary: c.onAccent,
      error: c.error,
      onError: c.surface,
      surface: c.surface,
      onSurface: c.textPrimary,
      onSurfaceVariant: c.textSecondary,
      outline: c.border,
    );
    final controlShape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(SfaRadius.control),
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: c.background,
      textTheme: SfaTypeScale.textTheme(c),
      extensions: [c],
      materialTapTargetSize: MaterialTapTargetSize.padded,
      appBarTheme: AppBarTheme(
        backgroundColor: c.background,
        foregroundColor: c.textPrimary,
        elevation: 0,
        scrolledUnderElevation: 0,
        titleTextStyle: TextStyle(
          fontSize: SfaTypeScale.title,
          fontWeight: FontWeight.w600,
          color: c.textPrimary,
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: c.surface,
        labelStyle: TextStyle(
          fontSize: SfaTypeScale.body,
          color: c.textSecondary,
        ),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: SfaSpacing.l,
          vertical: SfaSpacing.l,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(SfaRadius.control),
          borderSide: BorderSide(color: c.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(SfaRadius.control),
          borderSide: BorderSide(color: c.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(SfaRadius.control),
          borderSide: BorderSide(color: c.accent, width: 2),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: c.accent,
          foregroundColor: c.onAccent,
          minimumSize: const Size.fromHeight(SfaSize.button),
          shape: controlShape,
          textStyle: const TextStyle(
            fontSize: SfaTypeScale.body,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
      // Every button keeps the corners of RFC-4 (8), not the Material 3 stadium.
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(SfaSize.minTouchTarget, SfaSize.button),
          shape: controlShape,
          side: BorderSide(color: c.border),
          textStyle: const TextStyle(
            fontSize: SfaTypeScale.body,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          minimumSize: const Size(SfaSize.minTouchTarget, SfaSize.button),
          shape: controlShape,
        ),
      ),
      cardTheme: CardThemeData(
        color: c.surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(SfaRadius.card),
          side: BorderSide(color: c.border),
        ),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(
            top: Radius.circular(SfaRadius.sheet),
          ),
        ),
      ),
    );
  }
}
