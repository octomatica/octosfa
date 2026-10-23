import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/features/update/update_available_banner.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';

/// Task 7.8, S7-6 (ADR-0069 p. 6, В11): a released version newer than the app shows a strip on
/// «My day» that can be closed, with no store button; the work goes on.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late StreamController<SyncStatus> status;
  late List<String> dismissed;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );
  const banner = Key('update.available');

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_update_available_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c7' * 32);
    work = fieldWork(db, dir, appVersion: '1.0.0+3');
    status = StreamController<SyncStatus>.broadcast();
    dismissed = [];
  });

  tearDown(() async {
    await status.close();
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester, {bool canDismiss = true}) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: HomeScreen(
          session: session,
          work: work,
          sync: SyncControls(
            watchStatus: () => status.stream,
            syncNow: () async {},
            visitCompleted: () async {},
            dismissAppUpdate: canDismiss
                ? (version) async => dismissed.add(version)
                : null,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> emit(WidgetTester tester, SyncStatus s) async {
    status.add(s);
    await tester.pumpAndSettle();
  }

  testScreens('on «My day» only, with the version and no store button', (
    tester,
  ) async {
    await seedField(db);
    await show(tester);
    await emit(tester, const SyncStatus());
    expect(find.byKey(banner), findsNothing);

    await emit(tester, const SyncStatus(availableAppVersion: '1.1.0'));
    expect(find.byKey(banner), findsOneWidget);
    expect(find.text('Update available · 1.1.0'), findsOneWidget);
    expect(
      find.text('Install the new version from TestFlight or App Distribution.'),
      findsOneWidget,
    );
    // The close button is the only tap target: no store link before the stores (В11).
    expect(
      find.descendant(of: find.byKey(banner), matching: find.byType(InkWell)),
      findsOneWidget,
    );
    // The day is still there and works under the strip.
    expect(find.byKey(const Key('day.list')), findsOneWidget);

    await tester.tap(find.byKey(const Key('tab.outlets')));
    await tester.pumpAndSettle();
    expect(find.byKey(banner), findsNothing);
    expect(find.byKey(Key('outlet.$outletA')), findsOneWidget);

    await tester.tap(find.byKey(const Key('tab.day')));
    await tester.pumpAndSettle();
    expect(find.byKey(banner), findsOneWidget);
  });

  testScreens('closing it records the version; the status then hides it', (
    tester,
  ) async {
    await seedField(db);
    await show(tester);
    await emit(tester, const SyncStatus(availableAppVersion: '1.1.0'));

    await tester.tap(find.byKey(const Key('update.available.dismiss')));
    await tester.pumpAndSettle();
    expect(dismissed, ['1.1.0']);

    // The sync status follows the stored choice (SyncService.dismissAppUpdate).
    await emit(tester, const SyncStatus());
    expect(find.byKey(banner), findsNothing);
  });

  testScreens('no close button without a sync to remember it', (tester) async {
    await seedField(db);
    await show(tester, canDismiss: false);
    await emit(tester, const SyncStatus(availableAppVersion: '1.1.0'));
    expect(find.byKey(banner), findsOneWidget);
    expect(find.byKey(const Key('update.available.dismiss')), findsNothing);
  });

  testWidgets('reads in the dark theme', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.dark(),
        home: Scaffold(
          body: UpdateAvailableBanner(version: '1.1.0', onDismiss: () {}),
        ),
      ),
    );
    await expectLater(tester, meetsGuideline(textContrastGuideline));
    await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
  });

  test('carried by copyWith and compared', () {
    const s = SyncStatus(availableAppVersion: '1.1.0');
    expect(s.copyWith(running: true).availableAppVersion, '1.1.0');
    expect(s, isNot(const SyncStatus()));
  });
}
