// Integration test of task R.7 (scenario R-5) on a device or emulator against the API in containers
// (integration_test/stack.sh): sign-in and a visit in Russian. The texts come from the app's
// catalogue, the data from the server; the language is chosen as in the account menu.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/russian_test.dart --dart-define-from-file=integration_test/stack.json
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:sfa/app/app.dart';
import 'package:sfa/app/dependencies.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/l10n/language.dart';

import '../test/helpers/field_harness.dart';
import '../test/helpers/still_octopus.dart';

const fieldWorker = String.fromEnvironment('E2E_FIELD_EMAIL');
const password = String.fromEnvironment('E2E_PASSWORD');
const outletId = String.fromEnvironment('E2E_OUTLET_ID');

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  setUp(stillOctopus); // the sign-in octopus never lets pumpAndSettle settle

  late Directory shots;
  AppDependencies? running;

  /// Pumps frames in real time until [finder] finds something.
  Future<void> pumpUntil(
    WidgetTester tester,
    Finder finder, {
    Duration timeout = const Duration(seconds: 30),
  }) async {
    final deadline = DateTime.now().add(timeout);
    while (finder.evaluate().isEmpty) {
      if (DateTime.now().isAfter(deadline)) {
        fail('timed out waiting for $finder');
      }
      await Future<void>.delayed(const Duration(milliseconds: 100));
      await tester.pump();
    }
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await pumpUntil(tester, find.byKey(Key(key)));
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  setUp(() async {
    expect(
      [fieldWorker, password, outletId],
      everyElement(isNotEmpty),
      reason: 'run with --dart-define-from-file=integration_test/stack.json',
    );
    // A fresh install: no secrets, no database, no photos.
    await const FlutterSecureStorage().deleteAll();
    final dir = await getApplicationSupportDirectory();
    for (final e in dir.listSync()) {
      if (e.path.contains('sfa.db') || e.path.endsWith('/photos')) {
        e.deleteSync(recursive: true);
      }
    }
    shots = Directory.systemTemp.createTempSync('sfa_shots');
  });

  tearDown(() async {
    await running?.dispose();
    running = null;
    shots.deleteSync(recursive: true);
  });

  testWidgets('R-5: sign-in and a visit in Russian', (tester) async {
    // «Русский» in the account menu, not kept: the other tests stay in the phone's language.
    final language = LanguageController(AppLanguage.russian);
    running = await AppDependencies.create(
      AppConfig.fromEnvironment(),
      location: FakeLocation(),
      camera: FakeCamera(shots),
      language: language,
    );
    await tester.pumpWidget(
      SfaApp(
        auth: running!.auth,
        work: running!.work,
        sync: running!.sync,
        language: language,
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Войти'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('login.email')), fieldWorker);
    await tester.enterText(find.byKey(const Key('login.password')), password);
    await tester.tap(find.byKey(const Key('login.submit')));
    await pumpUntil(tester, find.byKey(const Key('project.name')));
    expect(find.text('Мой день'), findsWidgets);

    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletId');
    await tapKey(tester, 'outlet.start.slice1_visit');
    await pumpUntil(tester, find.byKey(const Key('visit.blocks')));
    expect(find.text('Завершить визит'), findsOneWidget);
    expect(find.text('0 из 1 обязательных'), findsWidgets);

    await tapKey(tester, 'block.before');
    expect(find.text('Следующий блок'), findsOneWidget);
    await tapKey(tester, 'photo.add.shelf_photo_before');
    await tapKey(tester, 'camera.shutter');
    await tapKey(tester, 'camera.done');
    await tapKey(tester, 'camera.close');
    await pumpUntil(tester, find.bySemanticsLabel(RegExp('^Фото, ')));
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    expect(find.text('1 из 1 обязательных'), findsOneWidget);
    await unmount(tester);
  });
}
