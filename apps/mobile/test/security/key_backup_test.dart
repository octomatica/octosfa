import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/security/key_backup.dart';
import 'package:sfa/sync/backoff.dart';
import 'package:sfa/sync/sync_service.dart';

import '../helpers/fake_api.dart';
import '../helpers/sync_harness.dart';

/// The copy of the database key goes to the server (ADR-0042 p. 7): in the first full sync session
/// after start and after every sign-in, until the server has it; failures never stop the sync.
void main() {
  const dbId = '55555555-5555-4555-8555-555555555555';
  late Directory dir;
  late AuthHarness h;
  late KeyBackup backup;
  late SyncService sync;
  late List<Object> errors;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_key_backup_test');
    h = await AuthHarness.create(directory: dir);
    h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
    h.api.routes[refreshPath] = (_, _) =>
        FakeReply(200, tokensBody('access-2', 'refresh-2'));
    h.api.routes[pullPath] = (_, _) => FakeReply(200, pullBody());
    h.api.routes[dbKeyPath(dbId)] = (_, _) => const FakeReply(204);
    errors = [];
    backup = KeyBackup(
      dbId: dbId,
      store: h.store,
      api: h.apiDio,
      onError: (e, _) => errors.add(e),
    );
    sync = SyncService(
      database: h.database,
      api: h.apiDio,
      storage: Dio(),
      clock: h.clock.call,
      backoff: Backoff(MidRandom()),
      onError: (e, _) => errors.add(e),
      keyBackup: backup,
    );
    await h.auth.login('field@example.test', 'secret');
  });

  tearDown(() async {
    await sync.dispose();
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  int puts() => h.api.requests
      .where((r) => r.path == dbKeyPath(dbId) && r.method == 'PUT')
      .length;

  test('a full session sends the key once, before the pull; upload-only sessions do not', () async {
    await sync.sync(upOnly: true);
    expect(puts(), 0);

    await sync.sync();
    expect(puts(), 1);
    final paths = h.api.requests.map((r) => r.path).toList();
    expect(paths.indexOf(dbKeyPath(dbId)), lessThan(paths.indexOf(pullPath)));
    final put = h.api.requests.firstWhere((r) => r.path == dbKeyPath(dbId));
    expect(put.headers['Authorization'], 'Bearer access-1');
    expect(h.api.bodies[h.api.requests.indexOf(put)], {
      'key': await h.store.readDatabaseKey(),
    });

    await sync.sync();
    expect(puts(), 1);
    expect(errors, isEmpty);
  });

  test('a new sign-in sends it again', () async {
    await sync.sync();
    expect(puts(), 1);
    // The repository of the app calls this after its sign-in (AuthRepository.onSignedIn).
    backup.signedIn();
    await sync.sync();
    expect(puts(), 2);
  });

  for (final (name, reply) in [
    ('no network', const FakeReply.offline()),
    ('copies not configured', FakeReply(503, error(503, 'off'))),
    ('outbox-only token', FakeReply(403, error(403, 'deactivated'))),
  ]) {
    test(
      '$name: the pull still runs, the next session tries again, nothing reported',
      () async {
        h.api.routes[dbKeyPath(dbId)] = (_, _) => reply;
        await sync.sync();
        expect(h.api.count(pullPath), 1);
        h.api.routes[dbKeyPath(dbId)] = (_, _) => const FakeReply(204);
        await sync.sync();
        expect(puts(), 2);
        expect(errors, isEmpty);
      },
    );
  }

  test('an unexpected answer is reported and retried', () async {
    h.api.routes[dbKeyPath(dbId)] = (_, _) =>
        FakeReply(500, error(500, 'boom'));
    await backup.ensure();
    expect(errors, [isA<DioException>()]);
    await backup.ensure();
    expect(puts(), 2);
  });

  test('without a key in the storage nothing is sent', () async {
    await h.store.deleteSessionSecrets();
    await backup.ensure();
    expect(puts(), 0);
  });
}
