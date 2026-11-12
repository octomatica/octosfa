// Every integration test in one app build. `flutter test integration_test` builds and installs the
// app once per file; a second Gradle build next to a running emulator can take it down (CI, task
// 1.8). integration_test/run-android.sh runs this file.
//
//   fvm flutter test integration_test/all_test.dart --dart-define-from-file=integration_test/stack.json
import 'package:flutter_test/flutter_test.dart';

import 'app_test.dart' as app;
import 'background_test.dart' as background;
import 'chat_test.dart' as chat;
import 'closing_test.dart' as closing;
import 'field_task_test.dart' as field_task;
import 'location_test.dart' as location;
import 'order_test.dart' as order;
import 'plan_test.dart' as plan;
import 'price_hint_test.dart' as price_hint;
import 'product_block_test.dart' as product_block;
import 'push_test.dart' as push;
import 'resilience_test.dart' as resilience;
import 'russian_test.dart' as russian;
import 'supervisor_test.dart' as supervisor;
import 'sync_test.dart' as sync;
import 'task_test.dart' as task;
import 'update_test.dart' as update;
import 'visit_test.dart' as visit;

void main() {
  // app_test, visit_test and background_test first: sync_test and resilience_test swap the secure
  // storage for an in-memory one, and the background engine reads the real one.
  group('app', app.main);
  group('visit', visit.main);
  group('russian', russian.main);
  group('background', background.main);
  group('product block', product_block.main);
  group('plan', plan.main);
  group('closing', closing.main);
  group('update', update.main);
  group('sync', sync.main);
  group('task', task.main);
  group('supervisor', supervisor.main);
  group('field task', field_task.main);
  group('price hint', price_hint.main);
  group('location', location.main);
  group('order', order.main);
  group('chat', chat.main);
  group('push', push.main);
  group('resilience', resilience.main);
}
