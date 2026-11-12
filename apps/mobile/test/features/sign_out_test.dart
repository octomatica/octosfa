import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/features/home/sign_out.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/l10n.dart';

/// ADR-0060: «Sign out» in the menu of the main screen; a warning when something is unsent.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late StreamController<SyncStatus> status;
  late int syncs;
  late int signOuts;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_sign_out_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c7' * 32);
    work = fieldWork(db, dir);
    status = StreamController<SyncStatus>.broadcast();
    syncs = 0;
    signOuts = 0;
  });

  tearDown(() async {
    await status.close();
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester, SyncStatus s) async {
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
          onSignOut: () => signOuts++,
        ),
      ),
    );
    await tester.pump();
    status.add(s);
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  Future<void> openSignOut(WidgetTester tester) async {
    await tapKey(tester, 'account.menu');
    expect(find.text('Field Worker'), findsOneWidget);
    expect(find.textContaining('f@example.test'), findsOneWidget);
    await tapKey(tester, 'account.signOut');
  }

  testScreens('everything sent: a short confirmation, then signs out', (
    tester,
  ) async {
    await show(tester, const SyncStatus());
    await openSignOut(tester);

    expect(find.text('Sign out?'), findsOneWidget);
    expect(
      find.text('You will need the internet to sign in again.'),
      findsOneWidget,
    );
    expect(find.byKey(const Key('signOut.sync')), findsNothing);
    // The progress indicator never settles: pump the dialog's exit only.
    await tester.tap(find.byKey(const Key('signOut.confirm')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));

    expect(signOuts, 1);
    expect(find.byKey(const Key('signOut.progress')), findsOneWidget);
  });

  testScreens('cancel keeps the user signed in', (tester) async {
    await show(tester, const SyncStatus());
    await openSignOut(tester);
    await tapKey(tester, 'signOut.cancel');

    expect(signOuts, 0);
    expect(find.byKey(const Key('signOut.dialog')), findsNothing);
  });

  testScreens('unsent visits and photos: the warning offers «Sync now»', (
    tester,
  ) async {
    await show(tester, const SyncStatus(pendingVisits: 3, pendingPhotos: 12));
    await openSignOut(tester);

    expect(find.text('Not everything is sent'), findsOneWidget);
    expect(
      find.textContaining('3 visits and 12 photos are not sent yet.'),
      findsOneWidget,
    );
    await tapKey(tester, 'signOut.sync');

    expect(syncs, 1);
    expect(signOuts, 0);
  });

  testScreens('O-9: a queued order is named in the warning and «Sync now» '
      'sends it before signing out', (tester) async {
    await show(tester, const SyncStatus(pendingOrders: 1, orderDrafts: 1));
    await openSignOut(tester);

    expect(find.text('Not everything is sent'), findsOneWidget);
    expect(find.textContaining('1 order is not sent yet.'), findsOneWidget);
    expect(find.textContaining('You have 1 order draft.'), findsOneWidget);
    await tapKey(tester, 'signOut.sync');

    expect(syncs, 1);
    expect(signOuts, 0);
  });

  testScreens('«Sign out anyway» signs out with unsent data', (tester) async {
    await show(tester, const SyncStatus(pendingVisits: 1));
    await openSignOut(tester);

    expect(find.text('Sign out anyway'), findsOneWidget);
    await tester.tap(find.byKey(const Key('signOut.confirm')));
    await tester.pump();

    expect(signOuts, 1);
  });

  testScreens('no menu without a sign-out callback', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: HomeScreen(session: session, work: work),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('account.menu')), findsNothing);
  });

  group('signOutWarning', () {
    test('nothing unsent -> no warning', () {
      expect(signOutWarning(const SyncStatus(), en), isNull);
    });

    test('one visit', () {
      expect(
        signOutWarning(const SyncStatus(pendingVisits: 1), en),
        '1 visit is not sent yet. They stay on this phone and will be sent '
        'after you sign in again with this account.',
      );
    });

    test('photos only', () {
      expect(
        signOutWarning(const SyncStatus(pendingPhotos: 2), en),
        startsWith('2 photos are not sent yet.'),
      );
    });

    test('an unfinished visit is deleted if another person signs in', () {
      expect(
        signOutWarning(const SyncStatus(visitInProgress: true), en),
        'You have an unfinished visit. If another person signs in on this '
        'phone, it will be deleted.',
      );
    });
    test('O-9: queued orders are listed with visits and photos; drafts are '
        'deleted if another person signs in (ADR-0139 p. 7)', () {
      expect(
        signOutWarning(
          const SyncStatus(
            pendingVisits: 2,
            pendingOrders: 1,
            pendingPhotos: 3,
          ),
          en,
        ),
        startsWith('2 visits, 1 order and 3 photos are not sent yet.'),
      );
      expect(
        signOutWarning(const SyncStatus(pendingOrders: 1), en),
        startsWith('1 order is not sent yet.'),
      );
      expect(
        signOutWarning(const SyncStatus(orderDrafts: 2), en),
        'You have 2 order drafts. If another person signs in on this phone, '
        'they will be deleted.',
      );
    });
  });
}
