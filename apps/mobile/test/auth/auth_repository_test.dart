import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/auth/auth_errors.dart';
import 'package:sfa/auth/auth_repository.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/sync/process_ports.dart';

import '../helpers/fake_api.dart';
import '../helpers/fake_ports.dart';

void main() {
  late Directory dir;
  late AuthHarness h;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_auth_test');
    h = await AuthHarness.create(
      directory: dir,
      photosDirectory: Directory('${dir.path}/photos'),
    );
  });

  tearDown(() async {
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  void loginReplies(FakeReply reply) =>
      h.api.routes[loginPath] = (_, _) => reply;

  group('login', () {
    test('sends credentials and the device, keeps refresh in secure storage, user and project '
        'in the database', () async {
      loginReplies(FakeReply(200, loginBody()));

      final session = await h.auth.login('  field@example.test ', 'secret');

      expect(session.project.name, 'Demo Merch');
      expect(session.user.email, 'field@example.test');
      expect(h.api.bodies.single, {
        'email': 'field@example.test',
        'password': 'secret',
        'device': {
          'device_id': 'install-1',
          'model': 'Test Phone',
          'os_version': 'Android 14 (SDK 34)',
          'app_version': '1.0.0+1',
        },
      });
      expect(await h.store.readRefreshToken(), 'refresh-1');
      expect(h.auth.currentAccessToken, 'access-1');
      expect(await h.database.loadSession(), (session.user, session.project));
    });

    for (final (status, failure) in [
      (401, LoginFailure.invalidCredentials),
      (403, LoginFailure.notAllowed),
      (429, LoginFailure.tooManyAttempts),
      (500, LoginFailure.unexpected),
    ]) {
      test('$status -> ${failure.name}, nothing is stored', () async {
        loginReplies(FakeReply(status, error(status, 'no')));

        await expectLater(
          h.auth.login('a@example.test', 'x'),
          throwsA(
            isA<LoginException>().having((e) => e.failure, 'failure', failure),
          ),
        );
        expect(await h.store.readRefreshToken(), isNull);
        expect(await h.database.loadSession(), isNull);
      });
    }

    test('no network -> offline', () async {
      loginReplies(const FakeReply.offline());

      await expectLater(
        h.auth.login('a@example.test', 'x'),
        throwsA(
          isA<LoginException>().having(
            (e) => e.failure,
            'failure',
            LoginFailure.offline,
          ),
        ),
      );
    });
  });

  group('restore', () {
    test('nothing stored -> no session', () async {
      expect(await h.auth.restore(), isNull);
    });

    test('after sign-in -> the stored session, without network', () async {
      loginReplies(FakeReply(200, loginBody()));
      final session = await h.auth.login('field@example.test', 'secret');
      h.api.routes.clear();

      expect(await h.auth.restore(), session);
      expect(h.api.requests, hasLength(1));
    });

    test('refresh token without a stored project -> no session', () async {
      await h.store.writeRefreshToken('refresh-1');
      expect(await h.auth.restore(), isNull);
    });
  });

  group('tokens', () {
    setUp(() async {
      loginReplies(FakeReply(200, loginBody()));
      await h.auth.login('field@example.test', 'secret');
    });

    test(
      'the access token is reused until shortly before it expires',
      () async {
        h.clock.now = h.clock.now.add(const Duration(minutes: 14));
        expect(await h.auth.accessToken(), 'access-1');

        h.clock.now = h.clock.now.add(const Duration(seconds: 31));
        expect(h.auth.currentAccessToken, isNull);
      },
    );

    test('an expired access token is refreshed; the new refresh token replaces the old one', () async {
      h.api.routes[refreshPath] = (_, body) {
        expect(body, {'refresh_token': 'refresh-1'});
        return FakeReply(200, tokensBody('access-2', 'refresh-2'));
      };
      h.clock.now = h.clock.now.add(const Duration(minutes: 15));

      expect(await h.auth.accessToken(), 'access-2');
      expect(await h.store.readRefreshToken(), 'refresh-2');
    });

    test('parallel refreshes send one request (a reused refresh token ends the session)', () async {
      final gate = Completer<void>();
      h.api.routes[refreshPath] = (_, _) async {
        await gate.future;
        return FakeReply(200, tokensBody('access-2', 'refresh-2'));
      };

      final both = Future.wait([h.auth.refresh(), h.auth.refresh()]);
      gate.complete();

      expect(await both, ['access-2', 'access-2']);
      expect(h.api.count(refreshPath), 1);
    });

    test('a rejected refresh ends the session: tokens forgotten, data kept, event sent', () async {
      h.api.routes[refreshPath] = (_, _) =>
          FakeReply(401, error(401, 'revoked'));
      final expired = expectLater(h.auth.sessionExpired, emits(null));

      await expectLater(
        h.auth.refresh(),
        throwsA(isA<SessionExpiredException>()),
      );
      await expired;
      expect(await h.store.readRefreshToken(), isNull);
      expect(h.auth.currentAccessToken, isNull);
      expect(await h.database.loadSession(), isNotNull);
      expect(await h.auth.restore(), isNull);
    });

    test('ADR-0038: the upload window of a deactivated account is kept, a normal refresh clears it', () async {
      Future<String?> stored() async =>
          (await (h.database.select(h.database.syncState)
                    ..where((s) => s.key.equals(SyncState.uploadUntil)))
                  .getSingleOrNull())
              ?.value;
      h.api.routes[refreshPath] = (_, _) => FakeReply(200, {
        ...tokensBody('access-2', 'refresh-2'),
        'upload_until': '2026-10-23T09:00:00.000Z',
      });
      await h.auth.refresh();
      expect(await stored(), '2026-10-23T09:00:00.000Z');

      h.api.routes[refreshPath] = (_, _) =>
          FakeReply(200, tokensBody('access-3', 'refresh-3'));
      await h.auth.refresh();
      expect(await stored(), isNull);
    });

    for (final code in ['user_deactivated', 'device_revoked']) {
      test(
        'ADR-0038 p. 4: 403 AccessRevoked ($code) deletes the local data and the tokens',
        () async {
          h.api.routes[refreshPath] = (_, _) =>
              FakeReply(403, {...error(403, 'revoked'), 'code': code});
          final revoked = expectLater(h.auth.accessRevoked, emits(code));

          await expectLater(
            h.auth.refresh(),
            throwsA(
              isA<AccessRevokedException>().having((e) => e.code, 'code', code),
            ),
          );
          await revoked;
          expect(await h.database.loadSession(), isNull);
          expect(await h.store.readRefreshToken(), isNull);
          expect(h.auth.currentAccessToken, isNull);
        },
      );
    }

    test('AccessRevoked empties the photo directory, files without a row too; the mark stays until sign-in', () async {
      final photos = Directory('${dir.path}/photos')..createSync();
      final orphan = File('${photos.path}/orphan.jpg')..writeAsStringSync('x');
      h.api.routes[refreshPath] = (_, _) =>
          FakeReply(403, {...error(403, 'revoked'), 'code': 'device_revoked'});

      await expectLater(
        h.auth.refresh(),
        throwsA(isA<AccessRevokedException>()),
      );

      expect(orphan.existsSync(), isFalse);
      expect(photos.existsSync(), isTrue);
      expect(await h.auth.wasRevoked(), isTrue);
    });

    test(
      'a 403 without the AccessRevoked code deletes nothing (ADR-0021 p. 2)',
      () async {
        h.api.routes[refreshPath] = (_, _) =>
            FakeReply(403, error(403, 'forbidden'));

        await expectLater(
          h.auth.refresh(),
          throwsA(isNot(isA<SessionExpiredException>())),
        );
        expect(await h.database.loadSession(), isNotNull);
        expect(await h.store.readRefreshToken(), 'refresh-1');
      },
    );

    test('a refresh without network keeps the session', () async {
      h.api.routes[refreshPath] = (_, _) => const FakeReply.offline();

      await expectLater(h.auth.refresh(), throwsA(isA<Exception>()));
      expect(await h.store.readRefreshToken(), 'refresh-1');
      expect(await h.auth.restore(), isNotNull);
    });

    test('a server error on refresh keeps the session', () async {
      h.api.routes[refreshPath] = (_, _) => FakeReply(503, error(503, 'down'));

      await expectLater(
        h.auth.refresh(),
        throwsA(isNot(isA<SessionExpiredException>())),
      );
      expect(await h.store.readRefreshToken(), 'refresh-1');
    });
  });

  group('logout (ADR-0060)', () {
    setUp(() async {
      loginReplies(FakeReply(200, loginBody()));
      await h.auth.login('field@example.test', 'secret');
    });

    test(
      'the server revokes the session; tokens go, local data stays',
      () async {
        h.api.routes[logoutPath] = (_, _) => const FakeReply(204);

        await h.auth.logout();

        expect(h.api.bodies.last, {'refresh_token': 'refresh-1'});
        expect(await h.store.readRefreshToken(), isNull);
        expect(h.auth.currentAccessToken, isNull);
        expect(await h.auth.restore(), isNull);
        expect(await h.database.loadSession(), isNotNull);
      },
    );

    test('without network: signed out on the phone all the same', () async {
      h.api.routes[logoutPath] = (_, _) => const FakeReply.offline();

      await h.auth.logout();

      expect(h.api.count(logoutPath), 1);
      expect(await h.store.readRefreshToken(), isNull);
      expect(await h.auth.restore(), isNull);
    });

    test(
      'a server that does not answer is not waited for longer than the timeout',
      () async {
        final never = Completer<FakeReply>();
        h.api.routes[logoutPath] = (_, _) => never.future;

        await h.auth.logout().timeout(
          AuthRepository.logoutTimeout + const Duration(seconds: 2),
        );

        expect(await h.store.readRefreshToken(), isNull);
      },
    );

    test('a second logout sends nothing', () async {
      h.api.routes[logoutPath] = (_, _) => const FakeReply(204);
      await h.auth.logout();
      await h.auth.logout();
      expect(h.api.count(logoutPath), 1);
    });
  });

  test(
    'ADR-0060: logout waits while a sync session holds the process lock',
    () async {
      final ports = FakePorts();
      final other = Directory.systemTemp.createTempSync('sfa_auth_logout_lock');
      final locked = await AuthHarness.create(
        directory: other,
        lock: SessionLock(ports),
      );
      locked.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
      locked.api.routes[logoutPath] = (_, _) => const FakeReply(204);
      await locked.auth.login('field@example.test', 'secret');

      final release = Completer<void>();
      final background = SessionLock(ports).run(() => release.future);
      await pumpEventQueue();

      final logout = locked.auth.logout();
      await Future<void>.delayed(const Duration(milliseconds: 200));
      expect(await locked.store.readRefreshToken(), 'refresh-1');

      release.complete();
      await background;
      await logout;
      expect(await locked.store.readRefreshToken(), isNull);
      expect(locked.api.count(logoutPath), 1);
      await locked.dispose();
      other.deleteSync(recursive: true);
    },
  );

  test('refresh without a stored refresh token -> session expired', () async {
    await expectLater(
      h.auth.refresh(),
      throwsA(isA<SessionExpiredException>()),
    );
    expect(h.api.requests, isEmpty);
  });

  test('ADR-0022 p. 3: a refresh waits while another isolate holds the process lock', () async {
    final ports = FakePorts();
    final other = Directory.systemTemp.createTempSync('sfa_auth_lock_test');
    final locked = await AuthHarness.create(
      directory: other,
      lock: SessionLock(ports),
    );
    locked.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
    locked.api.routes[refreshPath] = (_, _) =>
        FakeReply(200, tokensBody('access-2', 'refresh-2'));
    await locked.auth.login('field@example.test', 'secret');
    locked.clock.now = locked.clock.now.add(const Duration(minutes: 15));

    // A background task's session holds the lock.
    final release = Completer<void>();
    final background = SessionLock(ports).run(() => release.future);
    await pumpEventQueue();

    final token = locked.auth.accessToken();
    await Future<void>.delayed(const Duration(milliseconds: 200));
    expect(locked.api.count(refreshPath), 0);

    release.complete();
    await background;
    expect(await token, 'access-2');
    expect(locked.api.count(refreshPath), 1);
    await locked.dispose();
    other.deleteSync(recursive: true);
  });
}
