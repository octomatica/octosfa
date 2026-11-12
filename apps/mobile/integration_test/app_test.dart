// Integration tests of task 0.8 on a device or emulator against the API in a container
// (integration_test/stack.sh). Scenarios S0-3, S0-6, S0-M1, S0-M4.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/app_test.dart --dart-define-from-file=integration_test/stack.json
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:sfa/ui/icons/sfa_icons.dart';
import 'package:sfa/app/app.dart';
import 'package:sfa/app/dependencies.dart';
import 'package:sfa/config/app_config.dart';

import '../test/helpers/still_octopus.dart';

const fieldWorker = String.fromEnvironment('E2E_FIELD_EMAIL');
const observer = String.fromEnvironment('E2E_OBSERVER_EMAIL');
const password = String.fromEnvironment('E2E_PASSWORD');
const projectName = String.fromEnvironment('E2E_PROJECT_NAME');

/// Nothing listens on this port: the app behaves as without network.
const offlineConfig = AppConfig(apiBaseUrl: 'http://127.0.0.1:9');

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  setUp(stillOctopus); // the sign-in octopus never lets pumpAndSettle settle

  AppDependencies? running;

  const loginButtonKey = Key('login.submit');
  const loginErrorKey = Key('login.error');
  const projectKey = Key('project.name');
  final loginButton = find.byKey(loginButtonKey);

  /// Pumps frames in real time until [finder] finds something. The API and the database answer
  /// asynchronously, so `pumpAndSettle` alone can return before them.
  Future<void> pumpUntil(WidgetTester tester, Finder finder) async {
    final deadline = DateTime.now().add(const Duration(seconds: 30));
    while (finder.evaluate().isEmpty) {
      if (DateTime.now().isAfter(deadline)) {
        fail('timed out waiting for $finder');
      }
      await Future<void>.delayed(const Duration(milliseconds: 100));
      await tester.pump();
    }
    await tester.pumpAndSettle();
  }

  /// Starts the app as from the launcher: new dependencies over the files and secrets on the device.
  Future<void> launch(WidgetTester tester, [AppConfig? config]) async {
    await tester.pumpWidget(const SizedBox());
    await running?.dispose();
    running = await AppDependencies.create(
      config ?? AppConfig.fromEnvironment(),
    );
    await tester.pumpWidget(SfaApp(auth: running!.auth, work: running!.work));
    await pumpUntil(
      tester,
      find.byWidgetPredicate(
        (w) => w.key == loginButtonKey || w.key == projectKey,
      ),
    );
  }

  Future<void> signIn(WidgetTester tester, String email, String secret) async {
    await tester.enterText(find.byKey(const Key('login.email')), email);
    await tester.enterText(find.byKey(const Key('login.password')), secret);
    await tester.tap(loginButton);
    await pumpUntil(
      tester,
      find.byWidgetPredicate(
        (w) => w.key == loginErrorKey || w.key == projectKey,
      ),
    );
  }

  setUp(() async {
    expect(
      [fieldWorker, observer, password, projectName],
      everyElement(isNotEmpty),
      reason: 'run with --dart-define-from-file=integration_test/stack.json',
    );
    await running?.dispose();
    running = null;
    // A fresh install: no secrets, no database.
    await const FlutterSecureStorage().deleteAll();
    final dir = await getApplicationSupportDirectory();
    for (final f in dir.listSync().whereType<File>().where(
      (f) => f.path.contains('sfa.db'),
    )) {
      f.deleteSync();
    }
  });

  tearDown(() async {
    await running?.dispose();
    running = null;
  });

  testWidgets(
    'S0-3, S0-6: sign in -> project; restart -> project without sign-in; '
    'restart without network -> project, no error',
    (tester) async {
      await launch(tester);
      await signIn(tester, fieldWorker, password);
      expect(find.text(projectName), findsOneWidget);

      await launch(tester);
      expect(find.text(projectName), findsOneWidget);
      expect(loginButton, findsNothing);

      // The access token of the previous launch is gone with it: the app opens with no valid token.
      await launch(tester, offlineConfig);
      expect(find.text(projectName), findsOneWidget);
      expect(loginButton, findsNothing);
      expect(find.byIcon(SfaIcons.error), findsNothing);

      // Back online the session still works: the refresh token survived the offline launch.
      await launch(tester);
      await tester.pumpAndSettle(const Duration(seconds: 2));
      expect(find.text(projectName), findsOneWidget);
      expect(find.byKey(const Key('login.expired')), findsNothing);
    },
  );

  testWidgets('S0-M1: wrong password -> message, stays on the login screen', (
    tester,
  ) async {
    await launch(tester);
    await signIn(tester, fieldWorker, '$password-wrong');

    expect(find.text('Wrong email or password.'), findsOneWidget);
    expect(loginButton, findsOneWidget);
  });

  testWidgets('S0-M4: observer -> the app is for field staff and supervisors', (
    tester,
  ) async {
    await launch(tester);
    await signIn(tester, observer, password);

    expect(
      find.textContaining('for field staff and supervisors'),
      findsOneWidget,
    );
    expect(loginButton, findsOneWidget);
  });
}
