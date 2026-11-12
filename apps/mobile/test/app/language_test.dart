import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/ui/icons/sfa_icons.dart';
import 'package:sfa/app/app.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/reminders/end_of_day_reminder.dart';
import 'package:sfa/ui/widgets/number_field.dart';

import '../helpers/fake_api.dart';
import '../helpers/field_harness.dart';
import '../helpers/still_octopus.dart';

/// ADR-0094: the phone's language by default, «Language» in the settings, kept on the phone.
void main() {
  group('resolveLanguage', () {
    const supported = AppLocalization.locales;

    test('the first of the phone\'s languages the app has', () {
      expect(
        resolveLanguage(const [Locale('pl'), Locale('ru', 'RU')], supported),
        const Locale('ru'),
      );
      expect(
        resolveLanguage(const [Locale('en', 'US'), Locale('ru')], supported),
        const Locale('en'),
      );
    });

    test('R-8: neither Russian nor English -> English', () {
      expect(
        resolveLanguage(const [Locale('pl')], supported),
        const Locale('en'),
      );
      expect(resolveLanguage(null, supported), const Locale('en'));
    });

    test('a chosen language comes alone', () {
      expect(
        resolveLanguage([AppLanguage.russian.locale!], supported),
        const Locale('ru'),
      );
    });
  });

  group('LanguageController', () {
    late Directory dir;

    setUp(() => dir = Directory.systemTemp.createTempSync('sfa_language'));
    tearDown(() => dir.deleteSync(recursive: true));

    test('keeps the choice in a file; «System» removes it', () {
      final store = LanguageStore(dir);
      final language = LanguageController.load(store);
      expect(language.value, AppLanguage.system);

      language.choose(AppLanguage.russian);
      expect(language.value, AppLanguage.russian);
      expect(LanguageController.load(store).value, AppLanguage.russian);

      language.choose(AppLanguage.system);
      expect(File('${dir.path}/language').existsSync(), isFalse);
      expect(LanguageController.load(store).value, AppLanguage.system);
    });

    test(
      'strings outside the widgets: the choice, or the phone\'s languages',
      () {
        final language = LanguageController();
        expect(language.strings(const [Locale('ru', 'RU')]).localeName, 'ru');
        expect(language.strings(const [Locale('pl')]).localeName, 'en');
        language.choose(AppLanguage.english);
        expect(language.strings(const [Locale('ru')]).localeName, 'en');
      },
    );

    test('an unknown code means the phone\'s language', () {
      File('${dir.path}/language').writeAsStringSync('pl');
      expect(
        LanguageController.load(LanguageStore(dir)).value,
        AppLanguage.system,
      );
    });

    test(
      'a file that cannot be read or written is reported, the app goes on',
      () {
        // Not text: the read fails.
        final file = File('${dir.path}/language')..writeAsBytesSync([0xff]);
        final errors = <Object>[];
        final language = LanguageController.load(
          LanguageStore(dir),
          onError: (e, _) => errors.add(e),
        );
        expect(language.value, AppLanguage.system);
        expect(errors, hasLength(1));

        // A directory where the file should be: the write fails.
        file.deleteSync();
        Directory(file.path).createSync();
        language.choose(AppLanguage.english);
        expect(language.value, AppLanguage.english);
        expect(errors, hasLength(2));
      },
    );
  });

  group('the app', () {
    late Directory dir;
    late AuthHarness h;

    setUp(() async {
      stillOctopus();
      dir = Directory.systemTemp.createTempSync('sfa_language_app');
      h = await AuthHarness.create(directory: dir);
      h.api.routes[loginPath] = (_, _) => FakeReply(200, loginBody());
    });

    tearDown(() async {
      await h.dispose();
      dir.deleteSync(recursive: true);
    });

    Future<void> start(WidgetTester tester, LanguageController language) async {
      await tester.pumpWidget(
        SfaApp(
          auth: h.auth,
          work: fieldWork(h.database, dir),
          language: language,
        ),
      );
      await tester.pumpAndSettle();
    }

    Future<void> signIn(WidgetTester tester) async {
      await tester.enterText(
        find.byKey(const Key('login.email')),
        'field@example.test',
      );
      await tester.enterText(find.byKey(const Key('login.password')), 'secret');
      await tester.tap(find.byKey(const Key('login.submit')));
      await tester.pumpAndSettle();
    }

    Future<void> choose(WidgetTester tester, AppLanguage language) async {
      await tester.tap(find.byKey(const Key('account.menu')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('account.language')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key('language.${language.name}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
    }

    LanguageController load() => LanguageController.load(LanguageStore(dir));

    testScreens('R-5: «System» follows a Russian phone', (tester) async {
      tester.platformDispatcher.localesTestValue = const [Locale('ru', 'RU')];
      addTearDown(tester.platformDispatcher.clearLocalesTestValue);

      await start(tester, load());

      expect(find.text('Войти'), findsOneWidget);
      expect(find.text('Эл. почта'), findsOneWidget);
    });

    testScreens('R-8: «System» on a Polish phone is English', (tester) async {
      tester.platformDispatcher.localesTestValue = const [Locale('pl', 'PL')];
      addTearDown(tester.platformDispatcher.clearLocalesTestValue);

      await start(tester, load());

      expect(find.text('Sign in'), findsOneWidget);
    });

    testScreens(
      'R-6: «Русский» in the settings switches at once and stays after a restart',
      (tester) async {
        tester.platformDispatcher.localesTestValue = const [Locale('en', 'GB')];
        addTearDown(tester.platformDispatcher.clearLocalesTestValue);
        await start(tester, load());
        await signIn(tester);
        expect(find.text('My day'), findsOneWidget);

        await choose(tester, AppLanguage.russian);

        expect(find.text('Мой день'), findsOneWidget);
        expect(find.text('Точки'), findsOneWidget);

        // The settings show the choice, the languages always in themselves.
        await tester.tap(find.byKey(const Key('account.menu')));
        await tester.pumpAndSettle();
        expect(find.text('Язык'), findsOneWidget);
        expect(find.text('Русский'), findsOneWidget);
        await tester.tap(find.byKey(const Key('account.language')));
        await tester.pumpAndSettle();
        expect(find.text('Как в телефоне'), findsOneWidget);
        expect(find.text('English'), findsOneWidget);
        expect(
          find.descendant(
            of: find.byKey(const Key('language.russian')),
            matching: find.byIcon(SfaIcons.check),
          ),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const Key('language.russian')));
        await tester.pumpAndSettle();

        // A restart reads the choice from the phone; no network is asked.
        await unmount(tester);
        final requests = h.api.requests.length;
        await start(tester, load());
        expect(find.text('Мой день'), findsOneWidget);
        expect(h.api.requests, hasLength(requests));

        await choose(tester, AppLanguage.system);
        expect(find.text('My day'), findsOneWidget);
        expect(load().value, AppLanguage.system);
      },
    );

    testScreens('a language change rewrites the scheduled reminder', (
      tester,
    ) async {
      final notifications = _Notifications();
      final language = load();
      await tester.pumpWidget(
        SfaApp(
          auth: h.auth,
          work: fieldWork(h.database, dir),
          language: language,
          reminder: EndOfDayReminder(
            h.database,
            notifications,
            strings: language.strings,
          ),
        ),
      );
      await tester.pumpAndSettle();
      final before = notifications.calls;

      language.choose(AppLanguage.russian);
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 100)),
      );
      await tester.pumpAndSettle();

      expect(notifications.calls, greaterThan(before));
    });

    testScreens('the decimal separator follows the chosen language', (
      tester,
    ) async {
      tester.platformDispatcher.localesTestValue = const [Locale('en', 'GB')];
      tester.platformDispatcher.localeTestValue = const Locale('en', 'GB');
      addTearDown(tester.platformDispatcher.clearLocalesTestValue);
      addTearDown(tester.platformDispatcher.clearLocaleTestValue);
      final language = load();
      late String separator;
      await tester.pumpWidget(
        MaterialApp(
          localizationsDelegates: AppLocalization.delegates,
          supportedLocales: AppLocalization.locales,
          builder: (context, child) =>
              LanguageScope(controller: language, child: child!),
          home: Builder(
            builder: (context) {
              separator = decimalSeparator(context);
              return const SizedBox();
            },
          ),
        ),
      );
      expect(separator, '.');

      language.choose(AppLanguage.russian);
      await tester.pump();
      expect(separator, ',');
    });
  });
}

/// Counts what the reminder asks of the OS.
class _Notifications implements Notifications {
  int calls = 0;

  @override
  Future<void> schedule(
    int id,
    DateTime at,
    String title,
    String body, {
    required String channel,
    required String channelDescription,
  }) async => calls++;

  @override
  Future<void> cancel(int id) async => calls++;

  @override
  Future<bool> requestPermission() async => true;

  @override
  Future<bool> enabled() async => true;
}
