import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/push/push_background.dart';

import '../helpers/push.dart';

/// A push in the background (ADR-0116 p. 7, ADR-0120, scenario P-7).
void main() {
  late List<String> calls;
  late List<Object> errors;

  setUp(() {
    calls = [];
    errors = [];
  });

  Future<void> receive(Map<String, Object?> data, {required bool ios}) =>
      backgroundPush(
        data,
        ios: ios,
        schedule: () async => calls.add('schedule'),
        runNow: () async => calls.add('run'),
        onError: (error, _) => errors.add(error),
      );

  test('Android schedules the one-off sync task for a silent sync and a new '
      'task', () async {
    await receive(syncPush(), ios: false);
    await receive(taskPush('t1'), ios: false);
    expect(calls, ['schedule', 'schedule']);
  });

  test('iOS runs the session at once', () async {
    await receive(syncPush(), ios: true);
    expect(calls, ['run']);
  });

  test('a message, an unknown type and broken data do nothing', () async {
    await receive(chatPush('c1'), ios: false);
    await receive({'type': 'later.kind', 'project_id': pushProject}, ios: true);
    await receive({'type': 'sync'}, ios: false);
    expect(calls, isEmpty);
    expect(errors, isEmpty);
  });

  test('a failure is reported, not thrown', () async {
    await backgroundPush(
      syncPush(),
      ios: false,
      schedule: () => throw StateError('plugin'),
      runNow: () async {},
      onError: (error, _) => errors.add(error),
    );
    expect(errors, [isA<StateError>()]);
  });
}
