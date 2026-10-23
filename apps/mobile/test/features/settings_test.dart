import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/device/about_app.dart';
import 'package:sfa/device/device_registration.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/features/settings/settings_screen.dart';
import 'package:sfa/features/settings/tech_info_screen.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/fake_api.dart' show FakeDevice, projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/l10n.dart';

/// «Settings» from the gear of the main screen and «Technical information» for support (RFC-4
/// «Карта экранов»).
void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeShare share;
  late StreamController<SyncStatus> status;
  late int signOuts;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );
  final about = AboutApp(
    device: FakeDevice(),
    environment: 'staging',
    apiBaseUrl: 'https://api.staging.sfa.octomatica.io',
  );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_settings_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c8' * 32);
    share = FakeShare();
    status = StreamController<SyncStatus>.broadcast();
    signOuts = 0;
  });

  tearDown(() async {
    await status.close();
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(
    WidgetTester tester, {
    bool noAbout = false,
    SyncStatus s = const SyncStatus(),
    Locale? locale,
  }) async {
    final work = fieldWork(
      db,
      dir,
      about: noAbout ? null : about,
      share: share,
      clock: () => DateTime(2026, 10, 23, 14, 5, 9),
    );
    await tester.pumpWidget(
      MaterialApp(
        locale: locale,
        localizationsDelegates: AppLocalization.delegates,
        supportedLocales: AppLocalization.locales,
        theme: SfaTheme.light(),
        home: HomeScreen(
          session: session,
          work: work,
          sync: SyncControls(
            watchStatus: () async* {
              yield s;
              yield* status.stream;
            },
            syncNow: () async {},
            visitCompleted: () async {},
          ),
          onSignOut: () => signOuts++,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('account.menu')));
    await tester.pumpAndSettle();
  }

  Future<void> openTechInfo(WidgetTester tester) async {
    await tester.tap(find.byKey(const Key('settings.techInfo')));
    await tester.pumpAndSettle();
  }

  String entry(WidgetTester tester, String id) => tester
      .widgetList<Text>(
        find.descendant(
          of: find.byKey(Key('techInfo.$id')),
          matching: find.byType(Text),
        ),
      )
      .last
      .data!;

  testScreens('the gear opens the user, language, version and sign-out', (
    tester,
  ) async {
    await show(tester);

    expect(find.text('Settings'), findsOneWidget);
    expect(find.text('Field Worker'), findsOneWidget);
    expect(find.text('f@example.test\nDemo Merch'), findsOneWidget);
    expect(find.text('FW'), findsOneWidget);
    expect(find.text('1.0.0, build 1'), findsOneWidget);
    expect(find.text('Technical information'), findsOneWidget);
    expect(find.byKey(const Key('account.signOut')), findsOneWidget);
  });

  testScreens('«Sign out» asks, then goes back to the main screen', (
    tester,
  ) async {
    await show(tester, s: const SyncStatus(pendingVisits: 2));
    await tester.tap(find.byKey(const Key('account.signOut')));
    await tester.pumpAndSettle();

    // The warning knows what is unsent.
    expect(find.text('Not everything is sent'), findsOneWidget);
    await tester.tap(find.byKey(const Key('signOut.confirm')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));

    expect(signOuts, 1);
    expect(find.byKey(const Key('settings.list')), findsNothing);
    expect(find.byKey(const Key('signOut.progress')), findsOneWidget);
  });

  testScreens('without the build facts: no version and no technical screen', (
    tester,
  ) async {
    await show(tester, noAbout: true);

    expect(find.byKey(const Key('settings.version')), findsNothing);
    expect(find.byKey(const Key('settings.techInfo')), findsNothing);
    expect(find.byKey(const Key('account.signOut')), findsOneWidget);
  });

  testScreens('technical information: what support asks for first', (
    tester,
  ) async {
    await show(
      tester,
      s: SyncStatus(
        pendingVisits: 1,
        pendingPhotos: 3,
        rejectedPhotos: 1,
        lastSuccessAt: DateTime(2026, 10, 23, 13, 0),
      ),
    );
    await openTechInfo(tester);

    expect(entry(tester, 'app'), 'OctoSFA 1.0.0+1');
    expect(entry(tester, 'environment'), 'staging');
    expect(entry(tester, 'server'), 'https://api.staging.sfa.octomatica.io');
    expect(entry(tester, 'device'), 'Test Phone');
    expect(entry(tester, 'os'), 'Android 14 (SDK 34)');
    expect(entry(tester, 'deviceId'), 'install-1');
    expect(entry(tester, 'userId'), userId);
    expect(entry(tester, 'projectId'), projectId);
    expect(entry(tester, 'lastSync'), '2026-10-23 13:00:00');
    expect(entry(tester, 'waiting'), '1 visit, 3 photos');
    expect(entry(tester, 'rejected'), '1 photo');
    expect(entry(tester, 'phoneTime'), '2026-10-23 14:05:09');
    expect(entry(tester, 'language'), 'en');
    expect(entry(tester, 'freeSpace'), '10.0 GB');
  });

  testScreens('«Share» gives the whole text to the share sheet', (
    tester,
  ) async {
    await show(tester);
    await openTechInfo(tester);
    await tester.tap(find.text('Share'));
    await tester.pumpAndSettle();

    expect(share.shared, hasLength(1));
    final shared = share.shared.single;
    expect(shared.subject, 'OctoSFA: technical information');
    final lines = shared.text.split('\n');
    expect(lines.first, 'OctoSFA: technical information');
    expect(lines, contains('Device ID: install-1'));
    expect(lines, contains('User ID: $userId'));
    expect(lines, contains('Last sync: Not synced yet'));
    expect(lines, contains('Waiting to be sent: nothing'));
    expect(shared.text, isNot(contains('token')));
  });

  testScreens('«Copy» puts the text on the clipboard', (tester) async {
    String? copied;
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (call) async {
        if (call.method == 'Clipboard.setData') {
          copied = (call.arguments as Map)['text'] as String;
        }
        return null;
      },
    );
    addTearDown(
      () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        null,
      ),
    );
    await show(tester);
    await openTechInfo(tester);
    await tester.tap(find.byKey(const Key('techInfo.copy')));
    await tester.pumpAndSettle();

    expect(copied, startsWith('OctoSFA: technical information\n'));
    expect(copied, contains('Device: Test Phone'));
    expect(find.text('Copied'), findsOneWidget);
  });

  testScreens('in Russian', (tester) async {
    await show(tester, locale: const Locale('ru'));
    expect(find.text('Настройки'), findsOneWidget);
    expect(find.text('1.0.0, сборка 1'), findsOneWidget);
    await openTechInfo(tester);

    expect(find.text('Техническая информация'), findsOneWidget);
    expect(find.text('Поделиться'), findsOneWidget);
    expect(find.text('ID устройства'), findsOneWidget);
    expect(entry(tester, 'freeSpace'), '10.0 ГБ');
    expect(entry(tester, 'language'), 'ru');
  });

  group('the lines', () {
    List<TechInfoEntry> entries({SyncStatus? status, int? free}) =>
        techInfoEntries(
          l10n: en,
          session: session,
          about: about,
          device: deviceInput,
          freeBytes: free,
          status: status,
          appLocale: 'en',
          phoneLocale: 'en_GB',
          now: DateTime(2026, 1, 2, 3, 4, 5),
        );

    test('without a sync the sync lines are left out', () {
      final ids = entries().map((e) => e.id).toList();
      expect(ids, isNot(contains('lastSync')));
      expect(ids, isNot(contains('waiting')));
      expect(ids, contains('phoneLocale'));
    });

    test('free space the OS does not tell is unknown', () {
      expect(entries().last.value, 'unknown');
    });

    test('tasks in the outbox are counted', () {
      final waiting = entries(status: const SyncStatus(pendingTasks: 2))
          .firstWhere((e) => e.id == 'waiting');
      expect(waiting.value, '2 tasks');
    });

    test('the text is a title and «label: value» lines', () {
      expect(
        techInfoText('T', const [
          TechInfoEntry('a', 'A', '1'),
          TechInfoEntry('b', 'B', '2'),
        ]),
        'T\nA: 1\nB: 2',
      );
    });

    test('times and offsets', () {
      expect(techTime(DateTime(2026, 3, 4, 5, 6, 7)), '2026-03-04 05:06:07');
      expect(utcOffset(const Duration(hours: 3)), 'UTC+03:00');
      expect(utcOffset(const Duration(hours: -5, minutes: -30)), 'UTC-05:30');
      expect(utcOffset(Duration.zero), 'UTC+00:00');
    });

    test('the version with and without a build', () {
      expect(versionLabel('1.4.0+12', en), '1.4.0, build 12');
      expect(versionLabel('1.4.0+12', ru), '1.4.0, сборка 12');
      expect(versionLabel('1.4.0', en), '1.4.0');
    });
  });
}

final deviceInput = deviceRegistration(
  deviceId: 'install-1',
  model: 'Test Phone',
  osVersion: 'Android 14 (SDK 34)',
  appVersion: '1.0.0+1',
);
