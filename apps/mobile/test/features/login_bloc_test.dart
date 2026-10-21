import 'dart:io';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/features/login/login_bloc.dart';

import '../helpers/fake_api.dart';

void main() {
  late Directory dir;
  late AuthHarness h;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_login_test');
    h = await AuthHarness.create(directory: dir);
  });

  tearDown(() async {
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  const submit = LoginSubmitted(
    email: 'field@example.test',
    password: 'secret',
  );

  /// Submits [taps] times and waits for the attempt to end: the success path opens the encrypted
  /// database, which takes longer than any fixed pause on a busy CI runner.
  Future<void> signIn(LoginBloc bloc, {int taps = 1}) async {
    final ended = bloc.stream.firstWhere(
      (s) => s.status != LoginStatus.submitting,
    );
    for (var i = 0; i < taps; i++) {
      bloc.add(submit);
    }
    await ended.timeout(const Duration(seconds: 20));
  }

  blocTest<LoginBloc, LoginState>(
    'success -> session with the project',
    setUp: () =>
        h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody()),
    build: () => LoginBloc(h.auth),
    act: signIn,
    expect: () => [
      const LoginState(status: LoginStatus.submitting),
      isA<LoginState>()
          .having((s) => s.status, 'status', LoginStatus.success)
          .having((s) => s.session?.project.name, 'project', 'Demo Merch'),
    ],
  );

  blocTest<LoginBloc, LoginState>(
    'empty fields -> no request',
    build: () => LoginBloc(h.auth),
    act: (bloc) => bloc.add(const LoginSubmitted(email: ' ', password: '')),
    expect: () => [
      const LoginState(
        status: LoginStatus.failure,
        error: LoginError.emptyFields,
      ),
    ],
    verify: (_) => expect(h.api.requests, isEmpty),
  );

  for (final (reply, expected) in [
    (
      FakeReply(401, error(401, 'Invalid email or password')),
      LoginError.invalidCredentials,
    ),
    (FakeReply(403, error(403, 'mobile not allowed')), LoginError.notAllowed),
    (FakeReply(429, error(429, 'slow down')), LoginError.tooManyAttempts),
    (FakeReply(500, error(500, 'boom')), LoginError.unexpected),
    (const FakeReply.offline(), LoginError.offline),
  ]) {
    blocTest<LoginBloc, LoginState>(
      '${reply.isOffline ? 'no network' : reply.status} -> ${expected.name}',
      setUp: () => h.api.routes[loginPath] = (_, _) => reply,
      build: () => LoginBloc(h.auth),
      act: signIn,
      expect: () => [
        const LoginState(status: LoginStatus.submitting),
        LoginState(status: LoginStatus.failure, error: expected),
      ],
    );
  }

  blocTest<LoginBloc, LoginState>(
    'a local failure after the API answered -> unexpected, the form is not locked',
    setUp: () async {
      h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
      await h.database.close();
    },
    build: () => LoginBloc(h.auth),
    act: signIn,
    expect: () => [
      const LoginState(status: LoginStatus.submitting),
      const LoginState(
        status: LoginStatus.failure,
        error: LoginError.unexpected,
      ),
    ],
  );

  blocTest<LoginBloc, LoginState>(
    'a second tap while signing in is ignored',
    setUp: () =>
        h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody()),
    build: () => LoginBloc(h.auth),
    act: (bloc) => signIn(bloc, taps: 2),
    skip: 2,
    expect: () => <LoginState>[],
    verify: (_) => expect(h.api.count(loginPath), 1),
  );
}
