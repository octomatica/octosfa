// Every integration test in one app build. `flutter test integration_test` builds and installs the
// app once per file; a second Gradle build next to a running emulator can take it down (CI, task
// 1.8). integration_test/run-android.sh runs this file.
//
//   fvm flutter test integration_test/all_test.dart --dart-define-from-file=integration_test/stack.json
import 'package:flutter_test/flutter_test.dart';

import 'app_test.dart' as app;
import 'sync_test.dart' as sync;
import 'visit_test.dart' as visit;

void main() {
  // app_test and visit_test first: sync_test swaps the secure storage for an in-memory one.
  group('app', app.main);
  group('visit', visit.main);
  group('sync', sync.main);
}
