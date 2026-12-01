import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/app_loader.dart';
import 'package:sfa/app/dependencies.dart';
import 'package:sfa/auth/auth_errors.dart';
import 'package:sfa/auth/initial_login.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/security/key_recovery.dart';
import 'package:sfa/security/secure_store.dart';

import '../helpers/fake_api.dart';

void main() {
  testWidgets('S1-M3: a failing key storage shows a message with a retry', (
    tester,
  ) async {
    var attempts = 0;
    Future<AppDependencies> create() async {
      attempts++;
      throw const KeyStoreException('KeyStoreError');
    }

    await tester.pumpWidget(AppLoader(create: create));
    await tester.pump();

    expect(find.byType(StartupErrorScreen), findsOneWidget);
    expect(find.textContaining('Your visits are safe'), findsOneWidget);
    expect(attempts, 1);

    await tester.tap(find.byKey(const Key('startup.retry')));
    await tester.pump();
    await tester.pump();

    expect(attempts, 2);
    expect(find.byType(StartupErrorScreen), findsOneWidget);
  });

  testWidgets(
    'S3-9: the data is there but its key is not — sign in to unlock, then the app opens',
    (tester) async {
      final recovery = _FakeRecovery();
      var attempts = 0;
      Future<AppDependencies> create() async {
        attempts++;
        throw DatabaseLockedException('db-1', recovery);
      }

      await tester.pumpWidget(AppLoader(create: create));
      await tester.pump();

      expect(
        find.text('Sign in to unlock the visits saved on this phone'),
        findsOneWidget,
      );
      await tester.enterText(find.byKey(const Key('login.email')), 'f@x.test');
      await tester.enterText(find.byKey(const Key('login.password')), 'pw');

      recovery.failure = LoginFailure.offline;
      await tester.tap(find.byKey(const Key('login.submit')));
      await tester.pump();
      await tester.pump();
      expect(find.byKey(const Key('login.error')), findsOneWidget);
      expect(attempts, 1);

      // The phone holds unsent visits of another person (ADR-0042 p. 8): they must sign in first.
      recovery.failure = LoginFailure.otherUserData;
      await tester.tap(find.byKey(const Key('login.submit')));
      await tester.pump();
      await tester.pump();
      expect(
        find.textContaining('visits of another person that are not sent yet'),
        findsOneWidget,
      );
      expect(attempts, 1);

      recovery.failure = null;
      await tester.tap(find.byKey(const Key('login.submit')));
      await tester.pump();
      await tester.pump();
      expect(recovery.signIns, List.filled(3, ('f@x.test', 'pw')));
      // Signed in: the app opens its data again (with the key back, or a clean database).
      expect(attempts, 2);
    },
  );

  testWidgets('the unlock sign-in takes the host\'s login (ADR-0145 p. 2)', (
    tester,
  ) async {
    final recovery = _FakeRecovery();
    await tester.pumpWidget(
      AppLoader(
        create: () async => throw DatabaseLockedException('db-1', recovery),
        initialLogin: const SfaLogin('f@x.test', password: 'pw'),
      ),
    );
    await tester.pump();
    await tester.pump();

    expect(recovery.signIns, [('f@x.test', 'pw')]);
  });

  testWidgets('taken off the screen, it closes the database (a host app may '
      'start OctoSFA again, ADR-0145 p. 2)', (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    final dir = Directory.systemTemp.createTempSync('sfa_loader_test');
    addTearDown(() => dir.deleteSync(recursive: true));
    final deps = (await tester.runAsync(
      () => AppDependencies.create(
        const AppConfig(apiBaseUrl: 'http://api.test'),
        store: SecureStore(const FlutterSecureStorage()),
        dataDirectory: dir,
        device: FakeDevice(),
      ),
    ))!;
    await tester.pumpWidget(AppLoader(create: () async => deps));
    await tester.pump();
    await tester.pump();

    await tester.pumpWidget(const SizedBox());
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 200)),
    );
    await tester.pump(Duration.zero);

    final closed = await tester.runAsync(() async {
      try {
        await deps.database.customSelect('SELECT 1').get();
        return false;
      } on StateError {
        return true;
      }
    });
    expect(closed, isTrue);
  });
}

class _FakeRecovery implements KeyRecovery {
  final signIns = <(String, String)>[];
  LoginFailure? failure;

  @override
  Future<Session> signIn(String email, String password) async {
    signIns.add((email, password));
    final f = failure;
    if (f != null) throw LoginException(f);
    return const Session(
      user: UserRow(id: 'u', name: 'n', email: 'f@x.test'),
      project: ProjectRow(id: 'p', name: 'Demo'),
    );
  }
}
