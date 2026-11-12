import '../icons/sfa_icons.dart';

import 'package:flutter/material.dart';

import 'colors.dart';

/// Statuses always come with an icon, never by colour alone (RFC-4 principle 5).
enum SfaStatus {
  success(SfaIcons.done),
  warning(SfaIcons.warning),
  error(SfaIcons.error),
  pending(SfaIcons.uploading);

  const SfaStatus(this.icon);

  final IconData icon;

  Color color(SfaColors c) => switch (this) {
    success => c.success,
    warning => c.warning,
    error => c.error,
    pending => c.pending,
  };
}
