import 'package:flutter/material.dart';

import 'colors.dart';

/// Type scale 12 / 14 / 16 / 20 / 24 (RFC-4). The font is the system one: Roboto on Android,
/// SF Pro on iOS, so no family is set. Answer text and body copy use [body] (16).
abstract final class SfaTypeScale {
  static const double caption = 12;
  static const double small = 14;
  static const double body = 16;
  static const double title = 20;
  static const double headline = 24;

  static TextTheme textTheme(SfaColors c) => TextTheme(
    headlineSmall: TextStyle(
      fontSize: headline,
      fontWeight: FontWeight.w600,
      color: c.textPrimary,
    ),
    titleLarge: TextStyle(
      fontSize: title,
      fontWeight: FontWeight.w600,
      color: c.textPrimary,
    ),
    titleMedium: TextStyle(
      fontSize: body,
      fontWeight: FontWeight.w600,
      color: c.textPrimary,
    ),
    bodyLarge: TextStyle(fontSize: body, color: c.textPrimary),
    bodyMedium: TextStyle(fontSize: small, color: c.textSecondary),
    labelLarge: TextStyle(fontSize: body, fontWeight: FontWeight.w600),
    bodySmall: TextStyle(fontSize: caption, color: c.textSecondary),
  );
}
