import 'package:flutter/material.dart';

import 'colors.dart';

/// Statuses always come with an icon, never by colour alone (RFC-4 principle 5).
enum SfaStatus {
  success(Icons.check_circle_outline),
  warning(Icons.warning_amber_outlined),
  error(Icons.error_outline),
  pending(Icons.cloud_upload_outlined);

  const SfaStatus(this.icon);

  final IconData icon;

  Color color(SfaColors c) => switch (this) {
    success => c.success,
    warning => c.warning,
    error => c.error,
    pending => c.pending,
  };
}
