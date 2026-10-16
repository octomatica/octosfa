import 'package:flutter/widgets.dart';

import 'app/app.dart';
import 'app/dependencies.dart';
import 'config/app_config.dart';
import 'errors/error_reporting.dart';

Future<void> main() async {
  final config = AppConfig.fromEnvironment();
  // Sentry first, so errors of the start-up are reported too (off without SENTRY_DSN).
  await ErrorReporting.run(config, () async {
    WidgetsFlutterBinding.ensureInitialized();
    final dependencies = await AppDependencies.create(config);
    runApp(SfaApp(auth: dependencies.auth));
  });
}
