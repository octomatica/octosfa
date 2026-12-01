import 'dart:async';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/device/links.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';

/// Task 3.8, S3-8 (ADR-0044): an app older than the minimum version finishes the visit in
/// progress, starts no new one and asks to update only between visits, after the outbox is sent.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late StreamController<SyncStatus> status;
  late int syncs;
  const installed = '1.3.0+5';
  const minimum = '1.4.0+12';
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );
  const required = SyncStatus(
    requiredAppVersion: minimum,
    installedAppVersion: installed,
  );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_app_update_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c6' * 32);
    work = fieldWork(db, dir, appVersion: installed);
    status = StreamController<SyncStatus>.broadcast();
    syncs = 0;
  });

  tearDown(() async {
    await status.close();
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: HomeScreen(
          session: session,
          work: work,
          sync: SyncControls(
            watchStatus: () => status.stream,
            syncNow: () async => syncs++,
            visitCompleted: () async {},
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

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  Future<void> storeMinimum(String value) => db
      .into(db.syncState)
      .insertOnConflictUpdate(
        SyncStateCompanion.insert(
          key: SyncState.minAppVersion,
          value: Value(value),
        ),
      );

  testScreens('the outlet card starts no new visit', (tester) async {
    await seedField(db);
    await storeMinimum(minimum);
    await show(tester);
    await emit(tester, required);
    // The outbox is not sent yet: the app still works, the badge counts what is waiting —
    // nobody reinstalls the app over unsent visits (RFC-1: the outbox goes first).
    await emit(
      tester,
      const SyncStatus(
        requiredAppVersion: minimum,
        installedAppVersion: installed,
        pendingVisits: 1,
      ),
    );
    expect(find.byKey(const Key('update.screen')), findsNothing);
    expect(find.text('1 visit waiting for network'), findsOneWidget);
    expect(find.text('Update the app'), findsNothing);

    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    expect(find.byKey(const Key('outlet.update_required')), findsOneWidget);
    expect(find.byKey(const Key('outlet.start.slice1_visit')), findsNothing);
    expect(await db.select(db.visits).get(), isEmpty);
  });

  testScreens(
    'not in the middle of a visit: the visit goes on, the screen comes after the upload',
    (tester) async {
      await seedField(db);
      await show(tester);
      await emit(tester, const SyncStatus());
      await tapKey(tester, 'tab.outlets');
      await tapKey(tester, 'outlet.$outletA');
      await tapKey(tester, 'outlet.start.slice1_visit');
      expect(find.byKey(const Key('visit.finish')), findsOneWidget);

      // The minimum goes up during the visit.
      await storeMinimum(minimum);
      await emit(
        tester,
        const SyncStatus(
          requiredAppVersion: minimum,
          installedAppVersion: installed,
          visitInProgress: true,
        ),
      );
      expect(find.byKey(const Key('visit.finish')), findsOneWidget);
      expect(find.byKey(const Key('update.screen')), findsNothing);

      // Back on the home screen the visit in progress still opens.
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('update.screen')), findsNothing);
      await tapKey(tester, 'outlet.$outletA');
      expect(find.byKey(const Key('outlet.continue')), findsOneWidget);
      await tapKey(tester, 'outlet.continue');
      expect(find.byKey(const Key('visit.finish')), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();

      // Finished and waiting for the network: still no screen.
      await emit(
        tester,
        const SyncStatus(
          requiredAppVersion: minimum,
          installedAppVersion: installed,
          pendingVisits: 1,
          pendingPhotos: 2,
        ),
      );
      expect(find.byKey(const Key('update.screen')), findsNothing);

      // Everything is sent: «Update the app» takes the screen.
      await emit(tester, required);
      expect(find.byKey(const Key('update.screen')), findsOneWidget);
      expect(find.text('Update the app'), findsOneWidget);
      expect(
        find.text('Installed 1.3.0+5, required 1.4.0+12 or later'),
        findsOneWidget,
      );
      expect(find.byKey(const Key('tab.outlets')), findsNothing);
      // OctoSFA's own app: no store button, as before (ADR-0145 p. 8).
      expect(find.byKey(const Key('update.store')), findsNothing);

      await tapKey(tester, 'update.check');
      expect(syncs, 1);

      // The minimum went down again: back to work.
      await emit(tester, const SyncStatus());
      expect(find.byKey(const Key('update.screen')), findsNothing);
      expect(find.byKey(const Key('tab.outlets')), findsOneWidget);
    },
  );

  testScreens('inside a host app «Update» opens the host\'s store page '
      '(ADR-0145 p. 8, L-9)', (tester) async {
    final links = _Links();
    final store = Uri.parse(
      'https://play.google.com/store/apps/details?id=ly.automatica.octosfa',
    );
    work = fieldWork(
      db,
      dir,
      appVersion: installed,
      links: links,
      storeUrl: store,
    );
    await show(tester);
    await emit(tester, required);
    expect(find.text('Update'), findsOneWidget);

    await tapKey(tester, 'update.store');
    expect(links.opened, [store]);
    expect(syncs, 0);
  });

  test(
    'appBlocked needs the update, no visit in progress and an empty outbox',
    () {
      expect(required.appBlocked, isTrue);
      expect(const SyncStatus().appBlocked, isFalse);
      for (final s in const [
        SyncStatus(requiredAppVersion: minimum, visitInProgress: true),
        SyncStatus(requiredAppVersion: minimum, pendingVisits: 1),
        SyncStatus(requiredAppVersion: minimum, pendingPhotos: 1),
      ]) {
        expect(s.appUpdateRequired, isTrue);
        expect(s.appBlocked, isFalse);
      }
      final running = const SyncStatus(
        requiredAppVersion: minimum,
        installedAppVersion: installed,
        visitInProgress: true,
      ).copyWith(running: true);
      expect(running.requiredAppVersion, minimum);
      expect(running.installedAppVersion, installed);
      expect(running.visitInProgress, isTrue);
    },
  );
}

class _Links implements LinkOpener {
  final opened = <Uri>[];

  @override
  Future<bool> open(Uri link) async {
    opened.add(link);
    return true;
  }
}
