import 'dart:async';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/location/geolocation.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/sku_config.dart';

/// Widget tests of the field screens (task 1.9 «e2e»): «My day», «Outlets», the visit with its
/// blocks and camera, «Upload». Real encrypted database and visit store; platform parts are fakes.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeLocation location;
  late FakeCamera camera;
  late FieldWork work;
  late StreamController<SyncStatus> status;
  late int syncs;
  late int completed;
  late List<bool> reminderAnswers;
  late DateTime now;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    now = DateTime(2026, 10, 18, 11, 30);
    dir = Directory.systemTemp.createTempSync('sfa_screens_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c5' * 32);
    location = FakeLocation();
    camera = FakeCamera(dir);
    work = fieldWork(
      db,
      dir,
      location: location,
      camera: camera,
      clock: () => now,
    );
    status = StreamController<SyncStatus>.broadcast();
    syncs = 0;
    completed = 0;
    reminderAnswers = [];
  });

  tearDown(() async {
    await status.close();
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester, {bool withSync = true}) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: HomeScreen(
          session: session,
          work: work,
          sync: withSync
              ? SyncControls(
                  watchStatus: () => status.stream,
                  syncNow: () async => syncs++,
                  visitCompleted: () async => completed++,
                  reminderPermission: ReminderPermission(
                    shouldAsk: () async => reminderAnswers.isEmpty,
                    ask: ({required request}) async =>
                        reminderAnswers.add(request),
                  ),
                )
              : null,
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  Future<void> startAtCornerShop(WidgetTester tester) async {
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.slice1_visit');
  }

  Future<VisitRow> onlyVisit() => db.select(db.visits).getSingle();

  testScreens('«My day» without visits points to the outlets', (tester) async {
    await seedField(db);
    await show(tester);

    expect(find.text('Demo Merch'), findsOneWidget);
    expect(find.text('No visits today yet.'), findsOneWidget);
    await tapKey(tester, 'day.find_outlet');
    expect(find.text('Corner Shop'), findsOneWidget);
  });

  testScreens(
    'S1-4: «Outlets» lists the assigned outlets by name and searches them',
    (tester) async {
      await seedField(db);
      await show(tester);
      await tapKey(tester, 'tab.outlets');

      final names = tester
          .widgetList<ListTile>(find.byType(ListTile))
          .map((t) => (t.title! as Text).data)
          .toList();
      expect(names, ['Big Market', 'Corner Shop']);

      await tester.enterText(find.byKey(const Key('outlets.search')), 'corner');
      await tester.pumpAndSettle();
      expect(find.text('Big Market'), findsNothing);
      expect(find.text('Corner Shop'), findsOneWidget);

      await tester.enterText(
        find.byKey(const Key('outlets.search')),
        'nowhere',
      );
      await tester.pumpAndSettle();
      expect(find.text('No outlet matches the search.'), findsOneWidget);
    },
  );

  testScreens(
    'without outlets the tab says they come with the sync; pulling syncs',
    (tester) async {
      await seedField(db, outlets: const []);
      await show(tester);
      await tapKey(tester, 'tab.outlets');

      expect(find.textContaining('No outlets yet'), findsOneWidget);
      await tester.fling(
        find.byKey(const Key('outlets.list')),
        const Offset(0, 400),
        1000,
      );
      await tester.pumpAndSettle();
      expect(syncs, 1);
    },
  );

  testScreens('outlet cards are apart, not glued to each other', (
    tester,
  ) async {
    await seedField(db);
    await show(tester);
    await tapKey(tester, 'tab.outlets');

    Rect card(String id) => tester.getRect(
      find.ancestor(
        of: find.byKey(Key('outlet.$id')),
        matching: find.byType(Card),
      ),
    );
    final (a, b) = (card(outletA), card(outletB));
    final (upper, lower) = a.top < b.top ? (a, b) : (b, a);
    expect(lower.top - upper.bottom, SfaSpacing.s);
  });

  testScreens('S1-1: a visit from start to the outbox', (tester) async {
    await seedField(db, config: slice1Config(templates: ['slice1_visit']));
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    expect(find.text('Start visit'), findsOneWidget);
    await tapKey(tester, 'outlet.start.slice1_visit');

    // The overview: outlet, blocks with progress.
    expect(find.text('Corner Shop'), findsOneWidget);
    expect(find.text('0 of 1 required'), findsNWidgets(3));
    // «Promo» is optional until an answer starts it (sfa_config visitProgress).
    expect(find.text('Optional'), findsOneWidget);
    expect(find.byKey(const Key('visit.no_location')), findsNothing);

    // «Before work»: a photo with the app's camera.
    await tapKey(tester, 'block.before');
    await tapKey(tester, 'photo.add.shelf_photo_before');
    expect(find.byKey(const Key('camera.preview')), findsOneWidget);
    await tapKey(tester, 'camera.shutter');
    await tapKey(tester, 'camera.done');
    // A series: the camera stays for the next photo until the limit (3).
    expect(find.byKey(const Key('camera.shutter')), findsOneWidget);
    await tapKey(tester, 'camera.close');
    expect(
      find.byKey(const Key('photo.add.shelf_photo_before')),
      findsOneWidget,
    );
    expect(find.bySemanticsLabel('Photo, Waiting for upload'), findsOneWidget);

    // «Checks»: Yes / No.
    await tapKey(tester, 'block.next');
    expect(find.text('Display in place?'), findsOneWidget);
    await tester.tap(
      find.descendant(
        of: find.byKey(const Key('question.display_ok')),
        matching: find.byKey(const Key('answer.yes')),
      ),
    );
    await tester.pumpAndSettle();
    await tapKey(tester, 'block.next');
    await tapKey(tester, 'block.next');

    // «After work».
    await tapKey(tester, 'photo.add.shelf_photo_after');
    await tapKey(tester, 'camera.shutter');
    await tapKey(tester, 'camera.done');
    await tapKey(tester, 'camera.close');
    await tapKey(tester, 'block.next');

    expect(find.text('1 of 1 required'), findsNWidgets(3));
    expect(
      find.byWidgetPredicate((w) => w is Icon && w.semanticLabel == 'Done'),
      findsNWidgets(3),
    );
    await tapKey(tester, 'visit.finish');
    expect(find.text('Finish the visit?'), findsOneWidget);
    await tapKey(tester, 'confirm.finish');

    // The first finished visit explains the evening reminder once (ADR-0046, Г9).
    expect(find.byKey(const Key('reminder.explain')), findsOneWidget);
    await tapKey(tester, 'reminder.allow');
    expect(reminderAnswers, [true]);

    // Back on the outlets; «My day» has the visit waiting in the outbox, the sync was told.
    expect(find.text('Big Market'), findsOneWidget);
    await tapKey(tester, 'tab.day');
    expect(find.text('Waiting for upload'), findsOneWidget);
    final visit = await onlyVisit();
    expect(visit.status, VisitStatus.completed);
    expect(visit.finishLatitude, isNotNull);
    expect(await db.select(db.outbox).get(), hasLength(3));
    expect(completed, 1);
  });

  testScreens(
    'S3-11: little free space warns before the visit and lets it start',
    (tester) async {
      work = fieldWork(
        db,
        dir,
        location: location,
        camera: camera,
        clock: () => now,
        storage: FakeStorageInfo(100 * 1024 * 1024),
      );
      await seedField(db);
      await show(tester);
      await startAtCornerShop(tester);

      expect(find.byKey(const Key('visit.low_storage')), findsOneWidget);
      expect(find.textContaining('Less than 500 MB is free'), findsOneWidget);
      await tapKey(tester, 'visit.low_storage.ok');

      expect(find.byKey(const Key('visit.low_storage')), findsNothing);
      expect((await onlyVisit()).status, VisitStatus.draft);
    },
  );

  testScreens(
    'S1-7: «Finish visit» with gaps lists «block → question» and jumps there',
    (tester) async {
      await seedField(db);
      await show(tester);
      await startAtCornerShop(tester);

      // A started block with an unanswered required question.
      await tapKey(tester, 'block.promo');
      await tester.tap(find.byKey(const Key('answer.no')));
      await tester.pumpAndSettle();
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tapKey(tester, 'visit.finish');

      expect(find.text('Fill these in to finish the visit'), findsOneWidget);
      expect(find.text('Before work'), findsWidgets);
      expect(find.text('The block is not started'), findsNWidgets(3));
      expect(find.text('Promo → Promo stand'), findsNothing);
      expect(find.text('Finish the visit?'), findsNothing);

      await tester.tap(find.text('Checks').last);
      await tester.pumpAndSettle();
      expect(find.text('Display in place?'), findsOneWidget);
      expect(find.byKey(const Key('question.error')), findsNothing);

      // Filling a gap in does not bring the list back over the block.
      await tester.tap(
        find.descendant(
          of: find.byKey(const Key('question.display_ok')),
          matching: find.byKey(const Key('answer.yes')),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Fill these in to finish the visit'), findsNothing);
      expect(find.text('Display in place?'), findsOneWidget);
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.textContaining('has gaps'), findsNWidgets(2));
      expect((await onlyVisit()).status, VisitStatus.draft);
    },
  );

  testScreens('a missing photo minimum is shown on its question', (
    tester,
  ) async {
    await seedField(db);
    await show(tester);
    await startAtCornerShop(tester);
    await tapKey(tester, 'block.promo');
    await tapKey(tester, 'photo.add.promo_photo');
    await tapKey(tester, 'camera.shutter');
    await tapKey(tester, 'camera.done');
    await tapKey(tester, 'camera.close');
    await tester.pageBack();
    await tester.pumpAndSettle();
    await tapKey(tester, 'visit.finish');

    expect(find.text('Promo → Promo stand'), findsOneWidget);
    expect(find.text('Take at least 2 photos'), findsOneWidget);
    await tester.tap(find.text('Promo → Promo stand'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('question.error')), findsNWidgets(2));
    expect(find.text('Take at least 2 photos'), findsOneWidget);
  });

  testScreens(
    '«Back» keeps the visit in progress: first on «My day», opens as it was (S1-8)',
    (tester) async {
      await seedField(db);
      await show(tester);
      await startAtCornerShop(tester);
      await tapKey(tester, 'block.checks');
      await tester.tap(find.byKey(const Key('answer.no')).first);
      await tester.pumpAndSettle();
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tapKey(tester, 'tab.day');

      expect(find.text('In progress'), findsOneWidget);
      await tapKey(tester, 'day.continue');
      expect(find.text('1 of 1 required'), findsOneWidget);

      // Another outlet: the visit in progress comes first.
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tapKey(tester, 'tab.outlets');
      await tapKey(tester, 'outlet.$outletB');
      expect(
        find.textContaining('Finish the visit in progress'),
        findsOneWidget,
      );
      await tapKey(tester, 'outlet.continue');
      expect(find.text('Corner Shop'), findsOneWidget);
    },
  );

  testScreens('S1-6: without location the visit starts at once and says so', (
    tester,
  ) async {
    location.granted = LocationAccess.refused;
    await seedField(db);
    await show(tester);
    await startAtCornerShop(tester);

    expect(find.byKey(const Key('visit.no_location')), findsOneWidget);
    expect((await onlyVisit()).startLatitude, isNull);
  });

  testScreens('a photo is viewed full screen and deleted', (tester) async {
    await seedField(db);
    await show(tester);
    await startAtCornerShop(tester);
    await tapKey(tester, 'block.before');
    await tapKey(tester, 'photo.add.shelf_photo_before');
    await tapKey(tester, 'camera.shutter');
    // «Retake» throws the shot away.
    await tapKey(tester, 'camera.retake');
    expect(camera.shots.where((s) => File(s).existsSync()), isEmpty);
    await tapKey(tester, 'camera.shutter');
    await tapKey(tester, 'camera.done');
    await tapKey(tester, 'camera.close');

    final photo = await db.select(db.photos).getSingle();
    await tapKey(tester, 'photo.${photo.id}');
    expect(find.byType(InteractiveViewer), findsOneWidget);
    await tapKey(tester, 'photo.delete');

    expect(await db.select(db.photos).get(), isEmpty);
    expect(File(photo.filePath).existsSync(), isFalse);
    expect(find.byKey(Key('photo.${photo.id}')), findsNothing);
  });

  testScreens('the camera closes itself at the limit of the question', (
    tester,
  ) async {
    await seedField(db);
    await show(tester);
    await startAtCornerShop(tester);
    await tapKey(tester, 'block.before');
    for (var i = 0; i < 3; i++) {
      if (i == 0) await tapKey(tester, 'photo.add.shelf_photo_before');
      await tapKey(tester, 'camera.shutter');
      await tapKey(tester, 'camera.done');
    }

    expect(find.byKey(const Key('camera.shutter')), findsNothing);
    expect(await db.select(db.photos).get(), hasLength(3));
    // At the limit there is no empty slot.
    expect(find.byKey(const Key('photo.add.shelf_photo_before')), findsNothing);
  });

  testScreens('without camera access the camera says how to fix it', (
    tester,
  ) async {
    camera.unavailable = 'denied';
    await seedField(db);
    await show(tester);
    await startAtCornerShop(tester);
    await tapKey(tester, 'block.before');
    await tapKey(tester, 'photo.add.shelf_photo_before');

    expect(find.textContaining('no access to the camera'), findsOneWidget);
  });

  testScreens('the outlet card explains why a visit cannot start', (
    tester,
  ) async {
    await seedField(db, withConfig: false);
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    expect(find.byKey(const Key('outlet.no_config')), findsOneWidget);
  });

  testScreens('no template allows visits outside the plan', (tester) async {
    await seedField(db, config: slice1Config(unplanned: false));
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    expect(find.byKey(const Key('outlet.no_template')), findsOneWidget);
  });

  group('choosing the visit form (ADR-0033 p. 1, 5)', () {
    Future<void> openCard(WidgetTester tester, String outlet) async {
      await show(tester);
      await tapKey(tester, 'tab.outlets');
      await tapKey(tester, 'outlet.$outlet');
    }

    FilledButton button(WidgetTester tester, String template) =>
        tester.widget<FilledButton>(find.byKey(Key('outlet.start.$template')));

    testScreens('one form: «Start visit» starts it at once', (tester) async {
      await seedField(db, config: slice1Config(templates: ['slice1_visit']));
      await openCard(tester, outletA);
      expect(find.text('Choose the visit form'), findsNothing);
      expect(find.text('Start visit'), findsOneWidget);
    });

    testScreens('several forms are listed by name; a tap starts that one', (
      tester,
    ) async {
      await seedField(db);
      await openCard(tester, outletA);
      expect(find.text('Choose the visit form'), findsOneWidget);
      await tapKey(tester, 'outlet.start.photo_check');
      expect((await onlyVisit()).templateKey, 'photo_check');
    });

    testScreens('applies_to hides the forms of other outlets', (tester) async {
      await seedField(db, config: skuConfig(), outlets: [(outletA, 'Shop')]);
      await (db.update(db.outlets)..where((o) => o.id.equals(outletA))).write(
        const OutletsCompanion(chain: Value('B')),
      );
      await openCard(tester, outletA);
      expect(find.byKey(const Key('outlet.start.shelf')), findsNothing);
      expect(find.text('Start visit'), findsOneWidget, reason: 'audit only');
    });

    testScreens('a single form that cannot start shows the text, no button', (
      tester,
    ) async {
      await seedField(db, config: skuConfig(onlyShelf: true));
      await (db.update(db.outlets)..where((o) => o.id.equals(outletA))).write(
        const OutletsCompanion(chain: Value('A')),
      );
      await openCard(tester, outletA);
      expect(find.byKey(const Key('outlet.start.shelf')), findsNothing);
      expect(find.byKey(const Key('outlet.sku_not_ready')), findsOneWidget);
    });

    testScreens('the SKU data broke after the card opened: the tap starts '
        'nothing and says why', (tester) async {
      await seedField(db, config: skuConfig());
      await (db.update(db.outlets)..where((o) => o.id.equals(outletA))).write(
        const OutletsCompanion(chain: Value('A')),
      );
      await seedSku(db, outletA);
      await openCard(tester, outletA);
      expect(find.byKey(const Key('outlet.sku_not_ready')), findsNothing);
      await (db.delete(
        db.syncState,
      )..where((s) => s.key.equals(SyncState.skuComplete))).go();

      await tapKey(tester, 'outlet.start.shelf');

      expect(await db.select(db.visits).get(), isEmpty);
      expect(find.byKey(const Key('outlet.sku_not_ready')), findsOneWidget);
      expect(button(tester, 'shelf').onPressed, isNull);
    });

    testScreens('a form with SKU blocks waits for the product list; the others '
        'start', (tester) async {
      await seedField(db, config: skuConfig());
      await (db.update(db.outlets)..where((o) => o.id.equals(outletA))).write(
        const OutletsCompanion(chain: Value('A')),
      );
      await openCard(tester, outletA);
      expect(button(tester, 'shelf').onPressed, isNull);
      expect(button(tester, 'audit').onPressed, isNotNull);
      expect(find.byKey(const Key('outlet.sku_not_ready')), findsOneWidget);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      await seedSku(db, outletA);
      await tapKey(tester, 'outlet.$outletA');
      expect(button(tester, 'shelf').onPressed, isNotNull);
      expect(find.byKey(const Key('outlet.sku_not_ready')), findsNothing);
      await tapKey(tester, 'outlet.start.shelf');
      final visit = await onlyVisit();
      expect(visit.templateKey, 'shelf');
      expect(
        await (db.select(
          db.visitProducts,
        )..where((p) => p.visitId.equals(visit.id))).get(),
        hasLength(4),
      );
    });
  });

  Future<void> addVisit(
    String id,
    VisitStatus status, {
    String? rejection,
    String outlet = outletA,
    PhotoStatus? photo,
  }) async {
    await db
        .into(db.visits)
        .insert(
          VisitsCompanion.insert(
            id: id,
            userId: userId,
            projectId: projectId,
            outletId: outlet,
            configVersion: 1,
            templateKey: 'slice1_visit',
            status: status,
            startedAt: now.subtract(const Duration(hours: 1)).toUtc(),
            finishedAt: Value(
              now.subtract(const Duration(minutes: 40)).toUtc(),
            ),
            rejection: Value(rejection),
          ),
        );
    if (photo != null) {
      await db
          .into(db.photos)
          .insert(
            PhotosCompanion.insert(
              id: '$id-photo',
              visitId: id,
              questionKey: const Value('shelf_photo_before'),
              filePath: '${dir.path}/$id.jpg',
              takenAt: now.toUtc(),
              source: 'camera',
              status: photo,
              rejection: Value(
                photo == PhotoStatus.rejected ? 'too_large' : null,
              ),
            ),
          );
    }
  }

  testScreens('«My day» shows today\'s visits with their upload state', (
    tester,
  ) async {
    await seedField(db);
    await addVisit('v-sent', VisitStatus.accepted);
    await addVisit('v-wait', VisitStatus.completed, outlet: outletB);
    await addVisit('v-bad', VisitStatus.rejected, rejection: 'invalid_answers');
    await show(tester);

    expect(find.text('Sent'), findsOneWidget);
    expect(find.text('Waiting for upload'), findsOneWidget);
    expect(find.text('Not accepted'), findsOneWidget);
  });

  testScreens('«My day» starts over at midnight', (tester) async {
    await seedField(db);
    await addVisit('v-sent', VisitStatus.accepted);
    await show(tester);
    expect(find.text('Sent'), findsOneWidget);

    now = DateTime(2026, 10, 19, 0, 1);
    await tester.pump(const Duration(hours: 12, minutes: 31));
    await tester.pumpAndSettle();

    expect(find.text('Sent'), findsNothing);
    expect(find.text('No visits today yet.'), findsOneWidget);
  });

  testScreens(
    'S1-10: SyncBadge and «Upload» show the rejected visit with its reason',
    (tester) async {
      await seedField(db);
      await addVisit(
        'v-wait',
        VisitStatus.completed,
        photo: PhotoStatus.pending,
      );
      await addVisit(
        'v-bad',
        VisitStatus.rejected,
        rejection: 'invalid_answers',
        outlet: outletB,
        photo: PhotoStatus.rejected,
      );
      await show(tester);
      status.add(
        SyncStatus(
          pendingVisits: 1,
          pendingPhotos: 1,
          rejectedVisits: 1,
          rejectedPhotos: 1,
          lastSuccessAt: DateTime.utc(2026, 10, 18, 8, 5),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('1 visit, 1 photo not accepted'), findsOneWidget);

      await tapKey(tester, 'sync.badge');
      status.add(
        SyncStatus(
          pendingVisits: 1,
          rejectedVisits: 1,
          lastSuccessAt: DateTime.utc(2026, 10, 18, 8, 5),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('upload.visit.v-wait')), findsOneWidget);
      expect(find.text('1 photo'), findsOneWidget);
      expect(
        find.text('Some answers do not match the visit form.'),
        findsOneWidget,
      );
      expect(find.text('The photo file is too large.'), findsOneWidget);
      expect(
        find.text(
          'Contact your supervisor. They stay on this phone for 30 days.',
        ),
        findsOneWidget,
      );
      expect(find.textContaining('Last sync:'), findsOneWidget);

      await tapKey(tester, 'upload.sync');
      expect(syncs, 1);
    },
  );

  testScreens(
    'S3-7: a deactivated account sees «Needs attention» with the upload deadline',
    (tester) async {
      await seedField(db);
      await addVisit('v-wait', VisitStatus.completed);
      await show(tester);
      final until = DateTime.now().toUtc().add(const Duration(days: 2));
      status.add(SyncStatus(pendingVisits: 1, uploadUntil: until));
      await tester.pumpAndSettle();
      expect(find.textContaining('Upload possible until'), findsOneWidget);

      await tapKey(tester, 'sync.badge');
      status.add(SyncStatus(pendingVisits: 1, uploadUntil: until));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('upload.deactivated')), findsOneWidget);
      expect(
        find.textContaining('Your account is deactivated'),
        findsOneWidget,
      );
    },
  );

  testScreens('«Upload» with nothing left says everything is sent', (
    tester,
  ) async {
    await seedField(db);
    await show(tester);
    status.add(const SyncStatus());
    await tester.pumpAndSettle();
    expect(find.text('Not synced yet'), findsOneWidget);
    await tapKey(tester, 'sync.badge');
    status.add(const SyncStatus(noAccess: true, configUpdateRequired: true));
    await tester.pumpAndSettle();

    expect(find.text('Everything is sent.'), findsOneWidget);
    expect(find.textContaining('no access to the project'), findsOneWidget);
    expect(find.textContaining('Update the app'), findsOneWidget);
  });

  testScreens('«Upload» has no test hook outside the staging build', (
    tester,
  ) async {
    await seedField(db);
    await show(tester);
    status.add(const SyncStatus());
    await tapKey(tester, 'sync.badge');
    expect(find.byKey(const Key('upload.list')), findsOneWidget);
    expect(find.byKey(const Key('upload.test.delete_key')), findsNothing);
  });

  testScreens(
    'S3-9: «Upload» of the staging build deletes the key for the test',
    (tester) async {
      var deleted = 0;
      work = fieldWork(
        db,
        dir,
        clock: () => now,
        deleteDatabaseKey: () async => deleted++,
      );
      await seedField(db);
      await show(tester);
      status.add(const SyncStatus());
      await tapKey(tester, 'sync.badge');
      await tapKey(tester, 'upload.test.delete_key');
      expect(deleted, 1);
      expect(find.byKey(const Key('upload.test.key_deleted')), findsOneWidget);
      expect(find.textContaining('Close the app completely'), findsOneWidget);
    },
  );

  testScreens('without a sync there is no badge', (tester) async {
    await seedField(db);
    await show(tester, withSync: false);
    expect(find.byKey(const Key('sync.badge')), findsNothing);
  });
}
