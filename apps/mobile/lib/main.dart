import 'package:flutter/widgets.dart';

import 'config/app_config.dart';
import 'errors/error_reporting.dart';
import 'sfa.dart';

/// OctoSFA's own app: its Sentry, then the same start as inside a host app (ADR-0145 p. 3).
Future<void> main() async {
  final config = AppConfig.fromEnvironment();
  // Sentry first, so errors of the start-up are reported too (off without SFA_SENTRY_DSN).
  await ErrorReporting.run(config, () async {
    runApp(await startSfa(config: config));
  });
}
