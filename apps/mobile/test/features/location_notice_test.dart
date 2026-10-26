import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart' show GeoPoint;
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/location/geolocation.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';

/// The worker knows about the location log (L.5, ADR-0124 p. 14, В4): the notice once after the
/// project turns it on, «Location» in the settings while it is on.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeLocation location;
  late FieldWork work;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_location_notice_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'd9' * 32);
    await db.saveSession(session.user, session.project);
    location = FakeLocation();
    work = fieldWork(
      db,
      dir,
      location: location,
      clock: () => DateTime(2026, 10, 26, 10),
    );
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> setEnabled(WidgetTester tester, bool enabled) => tester.runAsync(
    () => db
        .into(db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.settings,
            value: Value(jsonEncode({'location_log_enabled': enabled})),
          ),
        ),
  );

  Future<void> show(WidgetTester tester, {Locale? locale}) async {
    await tester.pumpWidget(
      MaterialApp(
        locale: locale,
        localizationsDelegates: AppLocalization.delegates,
        supportedLocales: AppLocalization.locales,
        theme: SfaTheme.light(),
        home: HomeScreen(session: session, work: work, onSignOut: () {}),
      ),
    );
    await settle(tester);
  }

  Finder notice() => find.byKey(const Key('location.notice'));

  testScreens('the log off: no notice and no «Location» in the settings', (
    tester,
  ) async {
    await setEnabled(tester, false);
    await show(tester);

    expect(notice(), findsNothing);
    await tester.tap(find.byKey(const Key('account.menu')));
    await settle(tester);
    expect(find.byKey(const Key('settings.location')), findsNothing);
  });

  testScreens('the log turned on: the notice once, closed only by «Got it»; '
      'off and on again shows it again', (tester) async {
    await show(tester);
    expect(notice(), findsNothing);

    await setEnabled(tester, true);
    await settle(tester);
    expect(notice(), findsOneWidget);
    expect(find.text('Your company saves where you worked'), findsOneWidget);

    // Back does not close it.
    await tester.binding.handlePopRoute();
    await settle(tester);
    expect(notice(), findsOneWidget);

    await tester.tap(find.byKey(const Key('location.notice.ok')));
    await settle(tester);
    expect(notice(), findsNothing);

    // The app opened again: not shown again.
    await unmount(tester);
    await show(tester);
    expect(notice(), findsNothing);

    await setEnabled(tester, false);
    await settle(tester);
    await setEnabled(tester, true);
    await settle(tester);
    expect(notice(), findsOneWidget);
  });

  testScreens('«Location» in the settings: the explanation, access, points '
      'waiting and the phone settings (ru)', (tester) async {
    await setEnabled(tester, true);
    await tester.runAsync(
      () => db
          .into(db.syncState)
          .insert(
            SyncStateCompanion.insert(
              key: SyncState.locationNoticeSeen,
              value: const Value('true'),
            ),
          ),
    );
    location.granted = LocationAccess.refused;
    await tester.runAsync(
      () => work.location.log!.record(
        const GeoPoint(52.23, 21.01, 8),
        LocationSource.visitStart,
      ),
    );
    await show(tester, locale: const Locale('ru'));
    expect(notice(), findsNothing);

    await tester.tap(find.byKey(const Key('account.menu')));
    await settle(tester);
    await tester.tap(find.byKey(const Key('settings.location')));
    await settle(tester);

    expect(find.text('Журнал координат включён'), findsOneWidget);
    expect(find.text('Не разрешён'), findsOneWidget);
    expect(find.text('1 точка'), findsOneWidget);
    await tester.tap(find.byKey(const Key('location.openSettings')));
    await settle(tester);
    expect(location.settingsOpened, 1);
  });
}

/// Lets the database streams answer between frames.
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 5; i++) {
    await tester.runAsync(() => Future<void>.delayed(Duration.zero));
    await tester.pumpAndSettle();
  }
}
