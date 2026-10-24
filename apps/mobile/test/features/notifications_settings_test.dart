import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/settings/settings_screen.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/push/push_settings.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/fake_api.dart' show FakeApi, FakeReply, projectId, userId;
import '../helpers/field_harness.dart';

const settingsPath = '/api/mobile/v1/me/push-settings';

/// «Notifications» in the settings (push.md В3, scenario P-4, ADR-0119).
void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeApi api;
  late PushSettingsStore store;
  late bool osEnabled;
  late bool osGrants;
  late int osRequests;
  late int settingsOpened;
  var server = <String, Object?>{};
  var online = true;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_notifications_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'ca' * 32);
    server = {'tasks': true, 'chat_messages': true};
    online = true;
    api = FakeApi();
    api.routes[settingsPath] = (request, body) {
      if (!online) return const FakeReply.offline();
      if (request.method == 'PUT') server = {...server, ...body};
      return FakeReply(200, server);
    };
    store = PushSettingsStore(
      db,
      Dio(BaseOptions(baseUrl: 'http://api.test'))..httpClientAdapter = api,
    );
    osEnabled = true;
    osGrants = false;
    osRequests = 0;
    settingsOpened = 0;
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> messenger(bool on) => db
      .into(db.syncState)
      .insertOnConflictUpdate(
        SyncStateCompanion.insert(
          key: SyncState.settings,
          value: Value(jsonEncode({'messenger_enabled': on})),
        ),
      );

  Future<void> show(WidgetTester tester, {Locale? locale}) async {
    final work = fieldWork(
      db,
      dir,
      notifications: NotificationSettings(
        store: store,
        osEnabled: () async => osEnabled,
        requestOs: () async {
          osRequests++;
          if (osGrants) osEnabled = true;
          return osEnabled;
        },
        openOsSettings: () async => settingsOpened++,
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        locale: locale,
        localizationsDelegates: AppLocalization.delegates,
        supportedLocales: AppLocalization.locales,
        theme: SfaTheme.light(),
        home: SettingsScreen(session: session, work: work, onSignOut: () {}),
      ),
    );
    await tester.runAsync(() => pumpEventQueue(times: 50));
    await tester.pumpAndSettle();
  }

  bool switchOf(WidgetTester tester, String key) => tester
      .widget<SwitchListTile>(find.byKey(Key('notifications.$key')))
      .value;

  Future<void> tap(WidgetTester tester, String key) async {
    await tester.tap(find.byKey(Key('notifications.$key')));
    await tester.runAsync(() => pumpEventQueue(times: 50));
    await tester.pumpAndSettle();
  }

  testScreens(
    'both switches show what the server keeps; announcements cannot be switched off',
    (tester) async {
      await messenger(true);
      server = {'tasks': false, 'chat_messages': true};
      await show(tester);

      expect(find.text('Notifications'), findsOneWidget);
      expect(switchOf(tester, 'tasks'), isFalse);
      expect(switchOf(tester, 'chatMessages'), isTrue);
      expect(find.text('Announcements'), findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const Key('notifications.announcements')),
          matching: find.byType(Switch),
        ),
        findsNothing,
      );
      expect(find.byKey(const Key('notifications.osOff')), findsNothing);
    },
  );

  testScreens('without the messenger the section is the same (В3)', (
    tester,
  ) async {
    await messenger(false);
    await show(tester);

    expect(find.byKey(const Key('notifications.tasks')), findsOneWidget);
    expect(find.byKey(const Key('notifications.chatMessages')), findsOneWidget);
    expect(
      find.byKey(const Key('notifications.announcements')),
      findsOneWidget,
    );
  });

  testScreens('a switch goes to the server at once', (tester) async {
    await messenger(true);
    await show(tester);

    await tap(tester, 'chatMessages');
    expect(switchOf(tester, 'chatMessages'), isFalse);
    expect(server, {'tasks': true, 'chat_messages': false});
  });

  testScreens('offline the switch stays and goes when the network is back', (
    tester,
  ) async {
    online = false;
    await show(tester);

    await tap(tester, 'tasks');
    expect(switchOf(tester, 'tasks'), isFalse);
    expect(server['tasks'], isTrue);

    // Reopening offline keeps the change of the phone.
    await tester.pumpWidget(const SizedBox());
    await show(tester);
    expect(switchOf(tester, 'tasks'), isFalse);

    // The next successful sync session flushes it (SfaApp).
    online = true;
    await tester.runAsync(() => store.flush(userId));
    expect(server['tasks'], isFalse);
  });

  testScreens(
    'notifications off in the OS: the row says so, «Open settings» asks first',
    (tester) async {
      osEnabled = false;
      await show(tester);

      expect(find.text('Notifications are off on this phone'), findsOneWidget);
      // Refused for good: the phone's settings open.
      await tap(tester, 'openSettings');
      expect(osRequests, 1);
      expect(settingsOpened, 1);
      expect(find.byKey(const Key('notifications.osOff')), findsOneWidget);

      // The OS can still ask: allowed, no settings, the row goes.
      osGrants = true;
      await tap(tester, 'openSettings');
      expect(osRequests, 2);
      expect(settingsOpened, 1);
      expect(find.byKey(const Key('notifications.osOff')), findsNothing);
    },
  );

  testScreens('coming back from the phone settings reads the OS again', (
    tester,
  ) async {
    osEnabled = false;
    await show(tester);
    expect(find.byKey(const Key('notifications.osOff')), findsOneWidget);

    osEnabled = true;
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.runAsync(() => pumpEventQueue(times: 20));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('notifications.osOff')), findsNothing);
  });

  testScreens('a failing plugin counts as not allowed', (tester) async {
    final work = fieldWork(
      db,
      dir,
      notifications: NotificationSettings(
        store: store,
        osEnabled: () => throw StateError('plugin'),
        requestOs: () => throw StateError('plugin'),
        openOsSettings: () async => settingsOpened++,
      ),
    );
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        supportedLocales: AppLocalization.locales,
        home: SettingsScreen(session: session, work: work, onSignOut: () {}),
      ),
    );
    await tester.runAsync(() => pumpEventQueue(times: 50));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('notifications.osOff')), findsOneWidget);
    await tap(tester, 'openSettings');
    expect(settingsOpened, 1);
  });

  testScreens('in Russian', (tester) async {
    await messenger(true);
    osEnabled = false;
    await show(tester, locale: const Locale('ru'));

    expect(find.text('Уведомления'), findsOneWidget);
    expect(find.text('Задачи'), findsOneWidget);
    expect(find.text('Сообщения в чатах'), findsOneWidget);
    expect(find.text('Объявления'), findsOneWidget);
    expect(find.text('Открыть настройки'), findsOneWidget);
  });
}
