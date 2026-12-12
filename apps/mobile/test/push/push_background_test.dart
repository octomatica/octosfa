import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/push/push_background.dart';

import '../helpers/push.dart';

/// A push in the background (ADR-0116 p. 7, ADR-0120, scenario P-7).
void main() {
  late List<String> calls;
  late List<Object> errors;
  late bool session;

  setUp(() {
    calls = [];
    errors = [];
    session = true;
  });

  Future<void> receive(Map<String, Object?> data, {required bool ios}) =>
      backgroundPush(
        data,
        ios: ios,
        signedIn: () async {
          calls.add('session?');
          return session;
        },
        schedule: () async => calls.add('schedule'),
        runNow: () async => calls.add('run'),
        guard: (work) async {
          calls.add('guard');
          await work();
        },
        onError: (error, _) => errors.add(error),
      );

  List<String> work(List<String> steps) => [
    for (final step in steps) ...['guard', 'session?', step],
  ];

  test('Android schedules the one-off sync task for a silent sync and a new '
      'task', () async {
    await receive(syncPush(), ios: false);
    await receive(taskPush('t1'), ios: false);
    expect(calls, work(['schedule', 'schedule']));
  });

  test('iOS runs the session at once', () async {
    await receive(syncPush(), ios: true);
    expect(calls, work(['run']));
  });

  test('ADR-0145 p. 11: a push of the host app (no OctoSFA type) does '
      'nothing, not even Sentry', () async {
    final legacy = {'notification_id': '42', 'screen': 'news'};
    await receive(legacy, ios: false);
    await receive(legacy, ios: true);
    expect(calls, isEmpty);
    expect(errors, isEmpty);
  });

  test('ADR-0145 p. 11: without a session of OctoSFA (a user of the host) a '
      'sync push does nothing', () async {
    session = false;
    await receive(syncPush(), ios: false);
    await receive(taskPush('t1'), ios: true);
    expect(calls, ['guard', 'session?', 'guard', 'session?']);
    expect(errors, isEmpty);
  });

  test('a session that cannot be read is reported, nothing is done', () async {
    await backgroundPush(
      syncPush(),
      ios: false,
      signedIn: () => throw StateError('keystore'),
      schedule: () async => calls.add('schedule'),
      runNow: () async {},
      onError: (error, _) => errors.add(error),
    );
    expect(calls, isEmpty);
    expect(errors, [isA<StateError>()]);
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
      signedIn: () async => true,
      schedule: () => throw StateError('plugin'),
      runNow: () async {},
      onError: (error, _) => errors.add(error),
    );
    expect(errors, [isA<StateError>()]);
  });
}
