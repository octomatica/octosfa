import 'package:flutter/widgets.dart';

import 'app/app.dart';
import 'app/dependencies.dart';
import 'config/app_config.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final dependencies = await AppDependencies.create(
    AppConfig.fromEnvironment(),
  );
  runApp(SfaApp(auth: dependencies.auth));
}
