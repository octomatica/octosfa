import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/ui/icons/sfa_icons.dart';
import 'package:sfa/app/app.dart';
import 'package:sfa/features/login/login_bloc.dart';
import 'package:sfa/features/login/login_screen.dart';
import 'package:sfa/chat/chat_presence.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/push/push_service.dart';

import '../helpers/fake_api.dart';
import '../helpers/l10n.dart';
import '../helpers/field_harness.dart';
import '../helpers/push.dart';
import '../helpers/still_octopus.dart';

/// Widget tests of the login and project screens through the whole app (task 0.8 «e2e»): real
/// repository, encrypted database and secure store; the API is faked.
void main() {
  late Directory dir;
  late AuthHarness h;

  setUp(() async {
    stillOctopus();
    dir = Directory.systemTemp.createTempSync('sfa_app_test');
    h = await AuthHarness.create(directory: dir);
  });

  tearDown(() async {
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  Future<void> start(WidgetTester tester, AuthHarness harness) async {
    await tester.pumpWidget(
      SfaApp(auth: harness.auth, work: fieldWork(harness.database, dir)),
    );
    await tester.pumpAndSettle();
  }

  Future<void> signIn(WidgetTester tester, {String password = 'secret'}) async {
    await tester.enterText(
      find.byKey(const Key('login.email')),
      'field@example.test',
    );
    await tester.enterText(find.byKey(const Key('login.password')), password);
    await tester.tap(find.byKey(const Key('login.submit')));
    await tester.pumpAndSettle();
  }

  /// A restart: new repository and database over the same files and secure storage.
  Future<AuthHarness> restart(WidgetTester tester, {FakeApi? api}) async {
    await unmount(tester);
    await h.dispose();
    h = await AuthHarness.create(directory: dir, api: api, resetSecrets: false);
    await start(tester, h);
    return h;
  }

  testScreens(
    'S0-3: sign-in shows the project; after a restart the user stays signed in',
    (tester) async {
      h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
      await start(tester, h);
      expect(find.text('Sign in'), findsOneWidget);

      await signIn(tester);

      expect(find.text('My day'), findsOneWidget);
      expect(find.text('Demo Merch'), findsOneWidget);

      final api = FakeApi()
        ..routes[refreshPath] = (_, _) =>
            FakeReply(200, tokensBody('access-2', 'refresh-2'));
      await restart(tester, api: api);

      expect(find.text('Demo Merch'), findsOneWidget);
      expect(find.byKey(const Key('login.submit')), findsNothing);
    },
  );

  testScreens(
    'S0-6: restart without network shows the project without a network error',
    (tester) async {
      h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
      await start(tester, h);
      await signIn(tester);

      final offline = FakeApi()
        ..routes[refreshPath] = (_, _) => const FakeReply.offline();
      await restart(tester, api: offline);

      expect(find.text('Demo Merch'), findsOneWidget);
      expect(find.byIcon(SfaIcons.error), findsNothing);
      expect(offline.count(refreshPath), 1);
    },
  );

  testScreens('push follows the session and the language: the token after '
      'sign-in, deleted before sign-out, the notifications go after it '
      '(ADR-0116, P-5)', (tester) async {
    h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
    h.api.routes[logoutPath] = (_, _) => const FakeReply(204);
    final messaging = FakeMessaging();
    final tokens = FakePushTokens();
    final notices = FakeNotices();
    final language = LanguageController();
    final push = PushService(
      messaging: messaging,
      tokens: tokens,
      notices: notices,
      presence: ChatPresence(),
      platform: 'android',
      locale: () => language.strings().localeName,
      sync: () async {},
    );
    await tester.pumpWidget(
      SfaApp(
        auth: h.auth,
        work: fieldWork(h.database, dir),
        push: push,
        language: language,
      ),
    );
    await tester.pumpAndSettle();
    expect(notices.channels?['tasks']?.name, 'Tasks');
    expect(tokens.saved, isEmpty);

    // Nobody signed in at start: nothing of a previous user stays on the screen.
    expect(notices.cleared, 1);
    await signIn(tester);
    expect(tokens.saved, ['token-1 android en']);

    language.choose(AppLanguage.russian);
    await tester.pumpAndSettle();
    expect(notices.channels?['tasks']?.name, 'Задачи');
    expect(tokens.saved.last, 'token-1 android ru');

    await tester.tap(find.byKey(const Key('account.menu')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('account.signOut')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('signOut.confirm')));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
    expect(tokens.removed, 1);
    expect(messaging.deleted, 1);
    expect(notices.cleared, 2);
    expect(find.byKey(const Key('login.submit')), findsOneWidget);
    await unmount(tester);
    language.dispose();
  });

  testScreens('S0-M1: wrong password -> message, stays on the login screen', (
    tester,
  ) async {
    h.api.routes[loginPath] = (_, _) =>
        FakeReply(401, error(401, 'Invalid email or password'));
    await start(tester, h);

    await signIn(tester, password: 'wrong');

    expect(find.text('Wrong email or password.'), findsOneWidget);
    expect(find.byIcon(SfaIcons.error), findsOneWidget);
    expect(find.byKey(const Key('login.submit')), findsOneWidget);
    expect(find.text('Demo Merch'), findsNothing);
  });

  testScreens(
    'S0-M4: role without mobile access -> explained, stays on the login screen',
    (tester) async {
      h.api.routes[loginPath] = (_, _) =>
          FakeReply(403, error(403, 'not allowed'));
      await start(tester, h);

      await signIn(tester);

      expect(
        find.text(loginErrorText(LoginError.notAllowed, en)),
        findsOneWidget,
      );
      expect(find.byKey(const Key('login.submit')), findsOneWidget);
    },
  );

  testScreens(
    'empty form -> asks for email and password without calling the API',
    (tester) async {
      await start(tester, h);

      await tester.tap(find.byKey(const Key('login.submit')));
      await tester.pumpAndSettle();

      expect(
        find.text(loginErrorText(LoginError.emptyFields, en)),
        findsOneWidget,
      );
      expect(h.api.requests, isEmpty);
    },
  );

  testScreens(
    'S0-M3: refresh rejected at start -> login screen says the session has ended',
    (tester) async {
      h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
      await start(tester, h);
      await signIn(tester);

      final api = FakeApi()
        ..routes[refreshPath] = (_, _) => FakeReply(401, error(401, 'revoked'));
      await restart(tester, api: api);

      expect(find.byKey(const Key('login.expired')), findsOneWidget);
      expect(find.text('Demo Merch'), findsNothing);
    },
  );

  FakeReply revokedReply(_, _) =>
      FakeReply(403, {...error(403, 'revoked'), 'code': 'device_revoked'});

  /// A refresh the server answers with `AccessRevoked`, in the test's clock: the screens read the
  /// database while it is wiped.
  Future<void> refuseRefresh(WidgetTester tester) async {
    var refused = false;
    unawaited(h.auth.refresh().then((_) {}, onError: (_) => refused = true));
    for (var i = 0; i < 50 && !refused; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    await tester.pumpAndSettle();
    expect(refused, isTrue);
  }

  testScreens(
    'S3-7: access revoked closes the open screens and shows why on sign-in',
    (tester) async {
      h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
      await start(tester, h);
      await signIn(tester);
      // A visit or «Upload» is open over «My day».
      unawaited(
        tester
            .state<NavigatorState>(find.byType(Navigator))
            .push(
              MaterialPageRoute<void>(
                builder: (_) => const Scaffold(body: Text('open visit')),
              ),
            ),
      );
      await tester.pumpAndSettle();

      h.api.routes[refreshPath] = revokedReply;
      await refuseRefresh(tester);
      expect(find.text('open visit'), findsNothing);
      expect(find.byKey(const Key('login.revoked')), findsOneWidget);
    },
  );

  testScreens(
    'S3-7: data deleted while the app was closed -> the next start says why',
    (tester) async {
      h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
      await start(tester, h);
      await signIn(tester);
      // As a background task would: the refresh is refused and the data deleted.
      h.api.routes[refreshPath] = revokedReply;
      await refuseRefresh(tester);

      await restart(tester, api: FakeApi());

      expect(find.byKey(const Key('login.revoked')), findsOneWidget);

      // A new sign-in clears the mark.
      h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
      await signIn(tester);
      expect(await h.auth.wasRevoked(), isFalse);
    },
  );

  testScreens('the button is disabled while signing in', (tester) async {
    h.api.routes[loginPath] = (_, _) async {
      await Future<void>.delayed(const Duration(seconds: 1));
      return FakeReply(200, loginBody());
    };
    await start(tester, h);
    await tester.enterText(
      find.byKey(const Key('login.email')),
      'field@example.test',
    );
    await tester.enterText(find.byKey(const Key('login.password')), 'secret');
    await tester.tap(find.byKey(const Key('login.submit')));
    await tester.pump();

    expect(find.text('Signing in…'), findsOneWidget);
    final button = tester.widget<FilledButton>(
      find.byKey(const Key('login.submit')),
    );
    expect(button.onPressed, isNull);

    await tester.pumpAndSettle(const Duration(seconds: 1));
    expect(find.text('Demo Merch'), findsOneWidget);
  });

  testScreens(
    'no network at sign-in is a calm warning, not a red error (RFC-4 principle 1)',
    (tester) async {
      h.api.routes[loginPath] = (_, _) => const FakeReply.offline();
      await start(tester, h);

      await signIn(tester);

      expect(find.text(loginErrorText(LoginError.offline, en)), findsOneWidget);
      expect(find.byIcon(SfaIcons.warning), findsOneWidget);
      expect(find.byIcon(SfaIcons.error), findsNothing);
    },
  );

  test('every error has its own message', () {
    final texts = LoginError.values.map((e) => loginErrorText(e, en)).toSet();
    expect(texts, hasLength(LoginError.values.length));
  });
}
