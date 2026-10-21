import 'dart:io';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/session/session_bloc.dart';

import '../helpers/fake_api.dart';

void main() {
  late Directory dir;
  late AuthHarness h;
  late Session signedIn;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_session_test');
    h = await AuthHarness.create(directory: dir);
  });

  tearDown(() async {
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  Future<void> signIn() async {
    h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
    signedIn = await h.auth.login('field@example.test', 'secret');
    h.api.routes.remove(loginPath);
  }

  blocTest<SessionBloc, SessionState>(
    'nobody signed in -> signed out',
    build: () => SessionBloc(h.auth),
    act: (bloc) => bloc.add(const SessionStarted()),
    expect: () => [const SessionSignedOut()],
  );

  blocTest<SessionBloc, SessionState>(
    'signed in with network: opens the project and renews the tokens in the background',
    setUp: () async {
      await signIn();
      h.api.routes[refreshPath] = (_, _) =>
          FakeReply(200, tokensBody('access-2', 'refresh-2'));
    },
    // A restart: the access token in memory is gone.
    build: () => SessionBloc(h.auth),
    act: (bloc) async {
      h.clock.now = h.clock.now.add(const Duration(hours: 1));
      bloc.add(const SessionStarted());
    },
    wait: const Duration(milliseconds: 50),
    expect: () => [SessionSignedIn(signedIn)],
    verify: (_) async {
      expect(h.api.count(refreshPath), 1);
      expect(await h.store.readRefreshToken(), 'refresh-2');
    },
  );

  blocTest<SessionBloc, SessionState>(
    'S0-6: no network and an expired access token -> the project, no error',
    setUp: signIn,
    build: () => SessionBloc(h.auth),
    act: (bloc) async {
      h.api.routes[refreshPath] = (_, _) => const FakeReply.offline();
      h.clock.now = h.clock.now.add(const Duration(hours: 1));
      bloc.add(const SessionStarted());
    },
    wait: const Duration(milliseconds: 50),
    expect: () => [SessionSignedIn(signedIn)],
    verify: (_) async => expect(await h.store.readRefreshToken(), 'refresh-1'),
  );

  blocTest<SessionBloc, SessionState>(
    'API down at start -> the project, no error',
    setUp: signIn,
    build: () => SessionBloc(h.auth),
    act: (bloc) async {
      h.api.routes[refreshPath] = (_, _) => FakeReply(503, error(503, 'down'));
      h.clock.now = h.clock.now.add(const Duration(hours: 1));
      bloc.add(const SessionStarted());
    },
    wait: const Duration(milliseconds: 50),
    expect: () => [SessionSignedIn(signedIn)],
  );

  blocTest<SessionBloc, SessionState>(
    'S0-M3: refresh rejected -> asked to sign in again',
    setUp: signIn,
    build: () => SessionBloc(h.auth),
    act: (bloc) async {
      h.api.routes[refreshPath] = (_, _) =>
          FakeReply(401, error(401, 'revoked'));
      h.clock.now = h.clock.now.add(const Duration(hours: 1));
      bloc.add(const SessionStarted());
    },
    wait: const Duration(milliseconds: 50),
    expect: () => [
      SessionSignedIn(signedIn),
      const SessionSignedOut(expired: true),
    ],
  );

  blocTest<SessionBloc, SessionState>(
    'S3-7: access revoked -> signed out with the data deleted',
    setUp: signIn,
    build: () => SessionBloc(h.auth),
    act: (bloc) async {
      h.api.routes[refreshPath] = (_, _) => FakeReply(403, {
        ...error(403, 'revoked'),
        'code': 'user_deactivated',
      });
      h.clock.now = h.clock.now.add(const Duration(hours: 1));
      bloc.add(const SessionStarted());
    },
    wait: const Duration(milliseconds: 50),
    expect: () => [
      SessionSignedIn(signedIn),
      const SessionSignedOut(expired: true, revoked: true),
    ],
    verify: (_) async => expect(await h.database.loadSession(), isNull),
  );

  blocTest<SessionBloc, SessionState>(
    'local storage unreadable at start -> signed out, not a blank screen',
    setUp: () async {
      await signIn();
      await h.database.close();
    },
    build: () => SessionBloc(h.auth),
    act: (bloc) => bloc.add(const SessionStarted()),
    wait: const Duration(milliseconds: 50),
    expect: () => [const SessionSignedOut()],
  );

  test('ADR-0060: sign-out -> the sign-in screen without «session ended»; data stays', () async {
    await signIn();
    h.api.routes[logoutPath] = (_, _) => const FakeReply(204);
    final bloc = SessionBloc(h.auth)..add(SessionLoggedIn(signedIn));
    await bloc.stream
        .firstWhere((s) => s is SessionSignedIn)
        .timeout(const Duration(seconds: 10));

    bloc.add(const SessionLoggedOut());

    expect(
      await bloc.stream
          .firstWhere((s) => s is SessionSignedOut)
          .timeout(const Duration(seconds: 10)),
      const SessionSignedOut(),
    );
    expect(h.api.count(logoutPath), 1);
    expect(await h.auth.restore(), isNull);
    expect(await h.database.loadSession(), isNotNull);
    await bloc.close();
  });

  blocTest<SessionBloc, SessionState>(
    'sign-in opens the project',
    setUp: signIn,
    build: () => SessionBloc(h.auth),
    act: (bloc) => bloc.add(SessionLoggedIn(signedIn)),
    expect: () => [SessionSignedIn(signedIn)],
  );
}
