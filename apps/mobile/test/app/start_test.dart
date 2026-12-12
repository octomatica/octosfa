import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sentry_flutter/sentry_flutter.dart';
import 'package:sfa/app/app_loader.dart';
import 'package:sfa/app/package_resources.dart';
import 'package:sfa/app/start.dart';
import 'package:sfa/background/os_background_tasks.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/sfa.dart';
import 'package:sfa/security/secure_store.dart';
import 'package:sfa/sync/app_version.dart';

import '../helpers/fake_api.dart';
import '../helpers/fake_ports.dart';
import '../helpers/still_octopus.dart';

/// The entry point of OctoSFA as a package (ADR-0145 p. 3), with the plugins replaced: what a host
/// app gets from `startSfa` and what it is told back.
void main() {
  late Directory support;
  late FakeApi api;
  late List<String> calls;
  SfaBackgroundTaskIds? ids;

  setUp(() {
    stillOctopus();
    support = Directory.systemTemp.createTempSync('sfa_start_test');
    FlutterSecureStorage.setMockInitialValues({});
    api = FakeApi();
    api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
    api.routes[logoutPath] = (_, _) => const FakeReply(204);
    calls = [];
    ids = null;
  });

  tearDown(() => support.deleteSync(recursive: true));

  /// The plugins of a build that matches [mode] (`SFA_EMBEDDED`, ADR-0145 p. 7).
  SfaPlatform platform({SfaMode mode = SfaMode.standalone}) => SfaPlatform(
    supportDirectory: () async => support,
    initializeBackground: () async => calls.add('background'),
    startPush: () async {
      calls.add('push');
      return null;
    },
    backgroundTasks: (value) {
      ids = value;
      return null;
    },
    notifications: null,
    pushNotices: null,
    ports: FakePorts(),
    store: SecureStore(const FlutterSecureStorage()),
    http: api,
    embeddedBuild: mode == SfaMode.embedded,
    notificationIconSet: mode == SfaMode.embedded,
  );

  Future<Widget> start(
    WidgetTester tester, {
    SfaMode mode = SfaMode.standalone,
    SfaLogin? initialLogin,
    void Function(SfaSignOutReason reason)? onSignedOut,
    void Function()? onSignedIn,
    SfaBackgroundTaskIds backgroundTasks = SfaBackgroundTaskIds.standalone,
  }) async => (await tester.runAsync(
    () => startSfa(
      mode: mode,
      initialLogin: initialLogin,
      onSignedOut: onSignedOut,
      onSignedIn: onSignedIn,
      backgroundTasks: backgroundTasks,
      config: const AppConfig(apiBaseUrl: 'http://api.test'),
      platform: platform(mode: mode),
    ),
  ))!;

  /// Lets the files and the database answer (real I/O) until [finder] shows.
  Future<void> until(WidgetTester tester, Finder finder) async {
    for (var i = 0; i < 100 && finder.evaluate().isEmpty; i++) {
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 20)),
      );
      // Fake time too: the clients' timers.
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(finder, findsOneWidget);
  }

  /// Takes the app off the screen: the loader closes the database (real I/O).
  Future<void> stop(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox());
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 200)),
    );
    await tester.pump(Duration.zero);
  }

  final signInButton = find.byKey(const Key('login.submit'));
  final project = find.text('Demo Merch');

  testWidgets('returns the app without runApp and without Sentry', (
    tester,
  ) async {
    final app = await start(tester);
    await tester.pump();

    expect(app, isA<AppLoader>());
    expect(find.byType(AppLoader), findsNothing, reason: 'no runApp');
    expect(Sentry.isEnabled, isFalse);
    expect(calls, ['background', 'push']);

    await tester.pumpWidget(app);
    await until(tester, signInButton);
    expect(ids, same(SfaBackgroundTaskIds.standalone));
    await stop(tester);
  });

  testWidgets('the task names that cannot be kept do not stop the start', (
    tester,
  ) async {
    // A directory where the file goes: writing it fails.
    Directory('${support.path}/${SfaBackgroundTaskIds.fileName}')
        .createSync(recursive: true);
    await tester.pumpWidget(await start(tester));
    await until(tester, signInButton);
    expect(SfaBackgroundTaskIds.load(support), SfaBackgroundTaskIds.standalone);
    await stop(tester);
  });

  testWidgets('standalone: the data stays in the support directory', (
    tester,
  ) async {
    await tester.pumpWidget(await start(tester));
    await until(tester, signInButton);

    expect(File('${support.path}/sfa.db').existsSync(), isTrue);
    expect(Directory('${support.path}/sfa').existsSync(), isFalse);
    expect(SfaBackgroundTaskIds.load(support), SfaBackgroundTaskIds.standalone);
    await stop(tester);
  });

  testWidgets(
    'embedded: the data goes to <support>/sfa, the host\'s task names are used',
    (tester) async {
      const host = SfaBackgroundTaskIds.withPrefix('ly.automatica.octosfa');
      await tester.pumpWidget(
        await start(tester, mode: SfaMode.embedded, backgroundTasks: host),
      );
      await until(tester, signInButton);

      expect(File('${support.path}/sfa/sfa.db').existsSync(), isTrue);
      expect(File('${support.path}/sfa.db').existsSync(), isFalse);
      expect(ids, same(host));
      // For a push in the background, which starts without the host (ADR-0145 p. 10).
      expect(SfaBackgroundTaskIds.load(Directory('${support.path}/sfa')), host);
      await stop(tester);
    },
  );

  testWidgets('initialLogin without a password: the email is in its field', (
    tester,
  ) async {
    await tester.pumpWidget(
      await start(tester, initialLogin: SfaLogin('field@example.test')),
    );
    await until(tester, signInButton);

    final email = tester.widget<TextField>(
      find.byKey(const Key('login.email')),
    );
    final password = tester.widget<TextField>(
      find.byKey(const Key('login.password')),
    );
    expect(email.controller!.text, 'field@example.test');
    expect(password.controller!.text, isEmpty);
    expect(api.count(loginPath), 0);
    await stop(tester);
  });

  testWidgets(
    'initialLogin with a password signs in at once; the API sees sfaVersion; '
    '«Sign out» tells the host',
    (tester) async {
      final signedOut = <SfaSignOutReason>[];
      var signedIn = 0;
      final login = SfaLogin('field@example.test', password: 'secret');
      await tester.pumpWidget(
        await start(
          tester,
          mode: SfaMode.embedded,
          initialLogin: login,
          onSignedOut: signedOut.add,
          onSignedIn: () => signedIn++,
        ),
      );
      await until(tester, project);
      // The host remembers OctoSFA only now (ADR-0145 p. 2).
      expect(signedIn, 1);
      // The first attempt took the password: it is not kept for the rest of the work.
      expect(login.hasPassword, isFalse);

      expect(api.count(loginPath), 1);
      final request = api.requests.firstWhere((r) => r.path == loginPath);
      expect(request.headers[appVersionHeader], sfaVersion);
      final body = jsonEncode(api.bodies[api.requests.indexOf(request)]);
      expect(body, contains('"password":"secret"'));
      expect(body, contains('"app_version":"$sfaVersion"'));
      expect(signedOut, isEmpty);

      await tester.tap(find.byKey(const Key('account.menu')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('account.signOut')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('signOut.confirm')));
      await until(tester, signInButton);
      await tester.pump(const Duration(milliseconds: 20));

      expect(signedOut, [SfaSignOutReason.userRequested]);
      // A later sign-in screen of this start does not sign in again by itself.
      expect(api.count(loginPath), 1);
      final email = tester.widget<TextField>(
        find.byKey(const Key('login.email')),
      );
      expect(email.controller!.text, isEmpty);
      await stop(tester);
    },
  );

  testWidgets('a wrong password of the host form shows on the sign-in screen '
      'with the email filled in (В2)', (tester) async {
    api.routes[loginPath] = (_, _) =>
        FakeReply(401, error(401, 'Invalid email or password'));
    var signedIn = 0;
    await tester.pumpWidget(
      await start(
        tester,
        mode: SfaMode.embedded,
        initialLogin: SfaLogin('field@example.test', password: 'wrong'),
        onSignedIn: () => signedIn++,
      ),
    );
    await until(tester, find.byKey(const Key('login.error')));
    // Not signed in: the host does not remember OctoSFA (ADR-0145 p. 2).
    expect(signedIn, 0);

    final email = tester.widget<TextField>(
      find.byKey(const Key('login.email')),
    );
    expect(email.controller!.text, 'field@example.test');
    await stop(tester);
  });

  testWidgets('without a config it reads the SFA_ dart-defines: a build '
      'without them fails with the hint', (tester) async {
    Object? error;
    await tester.runAsync(() async {
      try {
        await startSfa(
          mode: SfaMode.embedded,
          platform: platform(mode: SfaMode.embedded),
        );
      } catch (e) {
        error = e;
      }
    });
    expect(
      error,
      isA<StateError>().having(
        (e) => e.message,
        'message',
        contains('SFA_API_BASE_URL'),
      ),
    );
  });

  group('the mode must match the build (SFA_EMBEDDED)', () {
    Future<Object?> startError(
      SfaMode mode, {
      required bool embeddedBuild,
      bool notificationIcon = true,
    }) async {
      try {
        await startSfa(
          mode: mode,
          config: const AppConfig(apiBaseUrl: 'http://api.test'),
          platform: SfaPlatform(
            supportDirectory: () async => support,
            initializeBackground: () async => calls.add('background'),
            embeddedBuild: embeddedBuild,
            notificationIconSet: notificationIcon,
          ),
        );
      } catch (e) {
        return e;
      }
      return null;
    }

    test(
      'embedded in a build without SFA_EMBEDDED=true fails loudly',
      () async {
        final error = await startError(SfaMode.embedded, embeddedBuild: false);
        expect(
          error,
          isA<StateError>().having(
            (e) => e.message,
            'message',
            allOf(
              contains('SfaMode.embedded'),
              contains('--dart-define=SFA_EMBEDDED=true'),
            ),
          ),
        );
        expect(calls, isEmpty, reason: 'nothing starts');
      },
    );

    test('standalone in a build with SFA_EMBEDDED=true fails loudly', () async {
      final error = await startError(SfaMode.standalone, embeddedBuild: true);
      expect(
        error,
        isA<StateError>().having(
          (e) => e.message,
          'message',
          allOf(
            contains('SfaMode.standalone'),
            contains('--dart-define=SFA_EMBEDDED=true'),
          ),
        ),
      );
      expect(calls, isEmpty, reason: 'nothing starts');
    });

    test('embedded without the host\'s notification icon fails loudly: '
        'OctoSFA\'s mipmap is not in the host\'s APK', () async {
      final error = await startError(
        SfaMode.embedded,
        embeddedBuild: true,
        notificationIcon: false,
      );
      expect(
        error,
        isA<StateError>().having(
          (e) => e.message,
          'message',
          allOf(
            contains('SfaMode.embedded'),
            contains('--dart-define=SFA_NOTIFICATION_ICON='),
            contains(standaloneNotificationIcon),
          ),
        ),
      );
      expect(calls, isEmpty, reason: 'nothing starts');
    });

    test(
      'standalone needs no notification icon: its own mipmap is the default',
      () {
        expect(
          () => checkSfaBuild(
            SfaMode.standalone,
            embeddedBuild: false,
            notificationIcon: false,
          ),
          returnsNormally,
        );
        expect(sfaNotificationIconSet, isFalse);
        expect(sfaNotificationIcon, standaloneNotificationIcon);
        expect(const SfaPlatform().notificationIconSet, sfaNotificationIconSet);
      },
    );

    test('the matching pairs pass; the platform takes the build constant', () {
      expect(
        () => checkSfaBuild(
          SfaMode.embedded,
          embeddedBuild: true,
          notificationIcon: true,
        ),
        returnsNormally,
      );
      expect(
        () => checkSfaBuild(SfaMode.standalone, embeddedBuild: false),
        returnsNormally,
      );
      expect(const SfaPlatform().embeddedBuild, sfaEmbedded);
      expect(
        () => checkSfaBuild(SfaMode.standalone),
        returnsNormally,
        reason: 'the tests of the app run without SFA_EMBEDDED',
      );
    });
  });

  test('the platform by default: the OS tasks under the given names, no push '
      'without Firebase', () async {
    final host = SfaBackgroundTaskIds.withPrefix(
      ['ly', 'automatica'].join('.'),
    );
    final tasks = const SfaPlatform().backgroundTasks(host);
    expect(tasks, isA<OsBackgroundTasks>());
    expect((tasks! as OsBackgroundTasks).ids, same(host));
    expect(host.sync, 'ly.automatica.sync');
    expect(await const SfaPlatform().startPush(), isNull);
  });

  test('SfaLogin never shows its password', () {
    final login = SfaLogin(['field', 'example.test'].join('@'), password: 'pw');
    expect(login.toString(), isNot(contains('pw')));
    expect(login.toString(), isNot(contains('field@')));
    expect(SfaLogin(login.email).hasPassword, isFalse);
    expect(login.takePassword(), 'pw');
    expect(login.takePassword(), isNull, reason: 'given once');
  });

  testWidgets('the first start without a session does not tell the host '
      'about a sign-out', (tester) async {
    final signedOut = <SfaSignOutReason>[];
    await tester.pumpWidget(
      await start(tester, mode: SfaMode.embedded, onSignedOut: signedOut.add),
    );
    await until(tester, signInButton);
    await tester.pump(const Duration(seconds: 1));

    expect(signedOut, isEmpty);
    await stop(tester);
  });

  /// Signs in through the host's login, then starts again with [refresh] as the server's answer
  /// to the renewal of the tokens: the access token is never on disk, so a start renews it.
  Future<List<SfaSignOutReason>> restartWith(
    WidgetTester tester,
    SfaMode mode,
    FakeHandler refresh,
  ) async {
    await tester.pumpWidget(
      await start(
        tester,
        mode: mode,
        initialLogin: SfaLogin('field@example.test', password: 'secret'),
      ),
    );
    await until(tester, project);
    await stop(tester);

    api.routes[refreshPath] = refresh;
    final signedOut = <SfaSignOutReason>[];
    await tester.pumpWidget(
      await start(tester, mode: mode, onSignedOut: signedOut.add),
    );
    await until(
      tester,
      find.byWidgetPredicate(
        (w) =>
            w.key == const Key('login.expired') ||
            w.key == const Key('login.revoked'),
      ),
    );
    await tester.pump(const Duration(milliseconds: 20));
    return signedOut;
  }

  FakeReply expired(_, _) => FakeReply(401, error(401, 'expired'));
  FakeReply revoked(_, _) =>
      FakeReply(403, {...error(403, 'revoked'), 'code': 'device_revoked'});

  testWidgets('embedded: an expired session tells the host why', (
    tester,
  ) async {
    final signedOut = await restartWith(tester, SfaMode.embedded, expired);
    expect(signedOut, [SfaSignOutReason.sessionExpired]);
    await stop(tester);
  });

  testWidgets('embedded: a revoked access tells the host why', (tester) async {
    final signedOut = await restartWith(tester, SfaMode.embedded, revoked);
    expect(signedOut, [SfaSignOutReason.accessRevoked]);
    await stop(tester);
  });

  testWidgets('standalone: no host to tell, OctoSFA\'s own screen says why', (
    tester,
  ) async {
    for (final refresh in [expired, revoked]) {
      final signedOut = await restartWith(tester, SfaMode.standalone, refresh);
      expect(signedOut, isEmpty);
      await stop(tester);
      api.routes.remove(refreshPath);
    }
  });

  group('a revoke mark from an earlier start, a sign-in handed over', () {
    /// The access was revoked in an earlier start (the mark stays until a sign-in), then the host
    /// hands over a new sign-in with [login] as the server's answer.
    Future<List<SfaSignOutReason>> handOver(
      WidgetTester tester,
      FakeHandler login,
      Finder shows,
    ) async {
      expect(await restartWith(tester, SfaMode.embedded, revoked), [
        SfaSignOutReason.accessRevoked,
      ]);
      await stop(tester);
      api.routes.remove(refreshPath);
      api.routes[loginPath] = login;
      final signedOut = <SfaSignOutReason>[];
      await tester.pumpWidget(
        await start(
          tester,
          mode: SfaMode.embedded,
          initialLogin: SfaLogin('field@example.test', password: 'secret'),
          onSignedOut: signedOut.add,
        ),
      );
      await until(tester, shows);
      await tester.pump(const Duration(milliseconds: 20));
      return signedOut;
    }

    testWidgets('the sign-in goes through, the host is not told', (
      tester,
    ) async {
      final signedOut = await handOver(
        tester,
        (_, _) => FakeReply(200, loginBody()),
        project,
      );
      expect(signedOut, isEmpty);
      await stop(tester);
    });

    testWidgets('a refusal of the server tells the host once', (tester) async {
      final signedOut = await handOver(
        tester,
        (_, _) => FakeReply(403, error(403, 'Forbidden')),
        find.byKey(const Key('login.error')),
      );
      expect(signedOut, [SfaSignOutReason.accessRevoked]);
      await stop(tester);
    });

    testWidgets('a wrong password stays on the sign-in screen', (tester) async {
      final signedOut = await handOver(
        tester,
        (_, _) => FakeReply(401, error(401, 'Invalid email or password')),
        find.byKey(const Key('login.error')),
      );
      expect(signedOut, isEmpty);
      await stop(tester);
    });
  });
}
