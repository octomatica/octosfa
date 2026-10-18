import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/sync/process_ports.dart';

import '../helpers/fake_api.dart';
import '../helpers/fake_ports.dart';
import '../helpers/sync_harness.dart';

const _v1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const _timeout = Duration(seconds: 5);

/// ADR-0022 p. 3: the sign-in and the sync of the app share one process lock. A refresh inside a
/// session runs under the lock the session holds, never waits for it.
void main() {
  late Directory dir;
  late SyncHarness h;
  late FakePorts ports;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_lock_refresh_test');
    ports = FakePorts();
    h = await SyncHarness.create(dir, lock: SessionLock(ports));
    await h.addVisit(_v1);
  });

  tearDown(() async {
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  Map<String, Object?> accepted() => {'missing_photo_ids': <String>[]};

  test('an expired access token is refreshed inside the session', () async {
    h.api.routes[visitPath(_v1)] = (_, _) => FakeReply(201, accepted());
    h.clock.now = h.clock.now.add(const Duration(minutes: 15));

    await h.sync.sync(upOnly: true).timeout(_timeout);

    expect(h.api.count(refreshPath), 1);
    expect(h.paths, [visitPath(_v1)]);
    expect(ports.names, isEmpty);
  });

  test('a 401 inside the session refreshes and repeats', () async {
    h.api.routes[visitPath(_v1)] = (request, _) =>
        request.headers['Authorization'] == 'Bearer access-2'
        ? FakeReply(201, accepted())
        : FakeReply(401, error(401, 'expired'));

    await h.sync.sync(upOnly: true).timeout(_timeout);

    expect(h.api.count(refreshPath), 1);
    expect(h.paths, [visitPath(_v1), visitPath(_v1)]);
  });

  test(
    'a token asked outside during the session waits and reuses its refresh',
    () async {
      h.api.routes[visitPath(_v1)] = (_, _) => FakeReply(201, accepted());
      final gate = Completer<void>();
      h.api.routes[refreshPath] = (_, _) async {
        await gate.future;
        return FakeReply(200, tokensBody('access-2', 'refresh-2'));
      };
      h.clock.now = h.clock.now.add(const Duration(minutes: 15));

      final session = h.sync.sync(upOnly: true);
      await pumpEventQueue();
      final outside = h.auth.auth.accessToken();
      await pumpEventQueue();
      gate.complete();

      await session.timeout(_timeout);
      expect(await outside.timeout(_timeout), 'access-2');
      expect(h.api.count(refreshPath), 1);
    },
  );
}
