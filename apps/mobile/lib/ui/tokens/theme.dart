import 'package:flutter/material.dart';

import '../icons/sfa_icons.dart';
import 'colors.dart';
import 'dimensions.dart';
import 'typography.dart';

/// Material 3 themes built only from the tokens (ADR-0112): white cards without borders on a
/// light grey background, a dark pill for what is selected, the accent only on the main action.
abstract final class SfaTheme {
  static ThemeData light() => _build(SfaColors.light, Brightness.light);

  static ThemeData dark() => _build(SfaColors.dark, Brightness.dark);

  static ThemeData _build(SfaColors c, Brightness brightness) {
    final scheme = ColorScheme(
      brightness: brightness,
      primary: c.accent,
      onPrimary: c.onAccent,
      primaryContainer: c.accentContainer,
      onPrimaryContainer: c.accent,
      secondary: c.accent,
      onSecondary: c.onAccent,
      // FilledButton.tonal.
      secondaryContainer: c.accentContainer,
      onSecondaryContainer: c.accent,
      error: c.error,
      onError: c.surface,
      surface: c.surface,
      onSurface: c.textPrimary,
      onSurfaceVariant: c.textSecondary,
      surfaceContainerHighest: c.surfaceMuted,
      surfaceTint: Colors.transparent,
      outline: c.outline,
      outlineVariant: c.border,
      shadow: c.shadow,
      inverseSurface: c.inverse,
      onInverseSurface: c.onInverse,
    );
    final controlShape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(SfaRadius.control),
    );
    const pill = StadiumBorder();
    const buttonText = TextStyle(
      fontSize: SfaTypeScale.body,
      fontWeight: FontWeight.w600,
    );
    OutlineInputBorder field(Color color, [double width = 1]) =>
        OutlineInputBorder(
          borderRadius: BorderRadius.circular(SfaRadius.control),
          borderSide: BorderSide(color: color, width: width),
        );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: c.background,
      canvasColor: c.background,
      textTheme: SfaTypeScale.textTheme(c),
      extensions: [c],
      materialTapTargetSize: MaterialTapTargetSize.padded,
      dividerTheme: DividerThemeData(color: c.border, space: 1),
      // «Back» and «Close» of the app bar in Lucide, as the rest of the icons (ADR-0143); the
      // back gesture and the system buttons are the platform's.
      actionIconTheme: ActionIconThemeData(
        backButtonIconBuilder: (context) =>
            Icon(SfaIcons.back(Theme.of(context).platform)),
        closeButtonIconBuilder: (context) => const Icon(SfaIcons.close),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: c.background,
        foregroundColor: c.textPrimary,
        elevation: 0,
        scrolledUnderElevation: 0,
        titleTextStyle: TextStyle(
          fontSize: SfaTypeScale.title,
          fontWeight: FontWeight.w700,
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
          vertical: SfaSpacing.m,
        ),
        // The edge of a field is at least 3:1 (`outline`), not the faint divider colour.
        border: field(c.outline),
        enabledBorder: field(c.outline),
        focusedBorder: field(c.accent, 2),
        errorBorder: field(c.error),
        focusedErrorBorder: field(c.error, 2),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: c.accent,
          foregroundColor: c.onAccent,
          minimumSize: const Size.fromHeight(SfaSize.button),
          shape: controlShape,
          textStyle: buttonText,
        ),
      ),
      // Every button keeps the corners of RFC-4 (12), not the Material 3 stadium: a stadium is a
      // chip or a segment.
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: c.textPrimary,
          minimumSize: const Size(SfaSize.minTouchTarget, SfaSize.button),
          shape: controlShape,
          side: BorderSide(color: c.outline),
          textStyle: buttonText,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          minimumSize: const Size(SfaSize.minTouchTarget, SfaSize.button),
          shape: controlShape,
        ),
      ),
      segmentedButtonTheme: SegmentedButtonThemeData(
        style: ButtonStyle(
          shape: const WidgetStatePropertyAll(pill),
          minimumSize: const WidgetStatePropertyAll(
            Size(SfaSize.minTouchTarget, SfaSize.minTouchTarget),
          ),
          side: WidgetStatePropertyAll(BorderSide(color: c.border)),
          backgroundColor: WidgetStateProperty.resolveWith(
            (states) =>
                states.contains(WidgetState.selected) ? c.inverse : c.surface,
          ),
          foregroundColor: WidgetStateProperty.resolveWith(
            (states) => states.contains(WidgetState.selected)
                ? c.onInverse
                : c.textPrimary,
          ),
          textStyle: const WidgetStatePropertyAll(
            TextStyle(
              fontSize: SfaTypeScale.small,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ),
      chipTheme: ChipThemeData(
        shape: StadiumBorder(side: BorderSide(color: c.border)),
        side: BorderSide(color: c.border),
        backgroundColor: c.surface,
        selectedColor: c.inverse,
        checkmarkColor: c.onInverse,
        labelStyle: TextStyle(
          fontSize: SfaTypeScale.small,
          fontWeight: FontWeight.w600,
          color: WidgetStateColor.resolveWith(
            (states) => states.contains(WidgetState.selected)
                ? c.onInverse
                : c.textPrimary,
          ),
        ),
        padding: const EdgeInsets.symmetric(horizontal: SfaSpacing.xs),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: c.navigation,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        height: SfaSize.navigationBar,
        indicatorColor: c.navigationIndicator,
        indicatorShape: pill,
        labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
        iconTheme: WidgetStateProperty.resolveWith(
          (states) => IconThemeData(
            size: SfaSize.icon,
            color: states.contains(WidgetState.selected)
                ? c.onNavigationIndicator
                : c.onNavigation,
          ),
        ),
        labelTextStyle: WidgetStateProperty.resolveWith(
          (states) => TextStyle(
            fontSize: SfaTypeScale.caption,
            fontWeight: states.contains(WidgetState.selected)
                ? FontWeight.w700
                : FontWeight.w500,
            color: states.contains(WidgetState.selected)
                ? c.navigationIndicator
                : c.onNavigation,
          ),
        ),
      ),
      cardTheme: CardThemeData(
        color: c.surface,
        surfaceTintColor: Colors.transparent,
        shadowColor: c.shadow,
        // A soft shadow instead of a border; the dark theme has no shadow, its cards are lighter
        // than the background.
        elevation: 1,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(SfaRadius.card),
        ),
        clipBehavior: Clip.antiAlias,
      ),
      listTileTheme: ListTileThemeData(
        iconColor: c.textSecondary,
        contentPadding: const EdgeInsets.symmetric(horizontal: SfaSpacing.l),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(SfaRadius.card),
        ),
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(
        color: c.accent,
        linearTrackColor: c.surfaceMuted,
        circularTrackColor: Colors.transparent,
      ),
      floatingActionButtonTheme: FloatingActionButtonThemeData(
        backgroundColor: c.accent,
        foregroundColor: c.onAccent,
        shape: const StadiumBorder(),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: c.inverse,
        contentTextStyle: TextStyle(
          fontSize: SfaTypeScale.small,
          color: c.onInverse,
        ),
        actionTextColor: c.onInverse,
        behavior: SnackBarBehavior.floating,
        shape: controlShape,
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: c.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(SfaRadius.sheet),
        ),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: c.surface,
        surfaceTintColor: Colors.transparent,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(
            top: Radius.circular(SfaRadius.sheet),
          ),
        ),
      ),
    );
  }
}
