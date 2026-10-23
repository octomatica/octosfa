import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/cupertino.dart' show CupertinoActionSheet;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/features/visit/block_screen.dart';
import 'package:sfa/photos/gallery.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/types_config.dart';

/// Task 2.12 through the screens (S2-4, S2-6, S2-9): a visit with every question type and
/// conditions from the outlet list to the outbox. Real encrypted database and visit store;
/// platform parts are fakes, as in field_screens_test.dart.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeCamera camera;
  late FakeGallery gallery;
  late FieldWork work;
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_types_screen_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c7' * 32);
    await seedField(db, config: typesConfig());
    await (db.update(db.outlets)..where((o) => o.id.equals(outletB))).write(
      const OutletsCompanion(channel: Value('hyper')),
    );
    camera = FakeCamera(dir);
    gallery = FakeGallery(dir, takenAt: '2026:10:17 10:00:00');
    work = fieldWork(
      db,
      dir,
      camera: camera,
      gallery: gallery,
      clock: () => DateTime(2026, 10, 18, 11, 30),
    );
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester, {Locale? locale}) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        supportedLocales: AppLocalization.locales,
        locale: locale,
        theme: SfaTheme.light(),
        home: HomeScreen(session: session, work: work),
      ),
    );
    await tester.pumpAndSettle();
  }

  /// Scrolls the block until [finder] is built and on screen.
  Future<void> reveal(
    WidgetTester tester,
    Finder finder, {
    double delta = 200,
  }) async {
    await tester.scrollUntilVisible(
      finder,
      delta,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
  }

  Future<void> tap(WidgetTester tester, Finder finder) async {
    await reveal(tester, finder);
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  /// [key] inside the card of [question].
  Finder inQuestion(String question, Finder finder) => find.descendant(
    of: find.byKey(Key('question.$question')),
    matching: finder,
  );

  Future<void> startAt(WidgetTester tester, String outlet) async {
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outlet');
    await tapKey(tester, 'outlet.start.types_visit');
  }

  testScreens('S2-4: a block shows only at outlets its condition holds for', (
    tester,
  ) async {
    await show(tester);
    await startAt(tester, outletA);
    expect(find.byKey(const Key('block.main')), findsOneWidget);
    expect(find.byKey(const Key('block.hyper')), findsNothing);
  });

  testScreens('S2-4: at a «hyper» outlet the block is there and required', (
    tester,
  ) async {
    await show(tester);
    await startAt(tester, outletB);
    expect(find.byKey(const Key('block.hyper')), findsOneWidget);
    expect(
      find.descendant(
        of: find.byKey(const Key('block.hyper')),
        matching: find.text('0 of 1 required'),
      ),
      findsOneWidget,
    );
  });

  testScreens(
    'every type from the fields to the outbox; a question hidden again does not go',
    (tester) async {
      await show(tester);
      await startAt(tester, outletA);
      await tapKey(tester, 'block.main');

      // «Promo period» and its photo appear only after «Yes».
      expect(find.byKey(const Key('question.promo_period')), findsNothing);
      await tester.tap(
        inQuestion('promo_present', find.byKey(const Key('answer.yes'))),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('question.promo_period')), findsOneWidget);
      await tap(
        tester,
        inQuestion('promo_period', find.byKey(const Key('date.from'))),
      );
      await tester.tap(find.text('Save'));
      await tester.pumpAndSettle();

      // allow_gallery: «Camera / Gallery» first.
      await tap(tester, find.byKey(const Key('photo.add.promo_photo')));
      expect(find.byKey(const Key('photo.source.camera')), findsOneWidget);
      await tester.tap(find.byKey(const Key('photo.source.gallery')));
      await tester.pumpAndSettle();
      await reveal(tester, find.bySemanticsLabel(RegExp('^Photo, ')));

      await tap(
        tester,
        inQuestion('facings', find.byKey(const Key('number.plus'))),
      );
      await tester.tap(
        inQuestion('facings', find.byKey(const Key('number.plus'))),
      );
      await tester.pumpAndSettle();
      await reveal(tester, inQuestion('weight', find.byType(TextField)));
      await tester.enterText(
        inQuestion('weight', find.byType(TextField)),
        '1.25',
      );
      await reveal(tester, inQuestion('price', find.byType(TextField)));
      await tester.enterText(
        inQuestion('price', find.byType(TextField)),
        '4,90',
      );
      await reveal(tester, inQuestion('note', find.byType(TextField)));
      await tester.enterText(
        inQuestion('note', find.byType(TextField)),
        'Fine',
      );
      await reveal(tester, inQuestion('comment', find.byType(TextField)));
      await tester.enterText(
        inQuestion('comment', find.byType(TextField)),
        'Line one\nLine two',
      );
      await tap(tester, find.byKey(const Key('choice.b')));
      await tap(tester, find.byKey(const Key('choice.open')));
      await tester.tap(find.byKey(const Key('choice.b4')));
      await tester.pumpAndSettle();
      await tap(tester, find.byKey(const Key('choice.x')));
      await tap(tester, find.byKey(const Key('choice.z')));
      await tap(
        tester,
        inQuestion('audit_date', find.byKey(const Key('date.open'))),
      );
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.pumpAndSettle();

      final visit = await db.select(db.visits).getSingle();
      Future<Map<String, Object?>> saved() async => {
        for (final a in await db.select(db.answers).get())
          a.questionKey: jsonDecode(a.value),
      };
      final answers = await saved();
      expect(answers, {
        'promo_present': true,
        'promo_period': {'from': '2026-10-18', 'to': '2026-10-18'},
        'promo_photo': [(await db.select(db.photos).getSingle()).id],
        'facings': 2,
        'weight': 1.25,
        'price': '4.90',
        'note': 'Fine',
        'comment': 'Line one\nLine two',
        'reason': 'b',
        'brand': 'b4',
        'features': ['x', 'z'],
        'audit_date': '2026-10-18',
      });
      final photo = await db.select(db.photos).getSingle();
      expect(photo.source, 'gallery');
      expect(
        photo.takenAt.isAtSameMomentAs(DateTime(2026, 10, 17, 10)),
        isTrue,
      );

      // «No» hides the period and the photo again: they do not leave the phone.
      await reveal(
        tester,
        inQuestion('promo_present', find.byKey(const Key('answer.no'))),
        delta: -200,
      );
      await tester.tap(
        inQuestion('promo_present', find.byKey(const Key('answer.no'))),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('question.promo_period')), findsNothing);

      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('4 of 4 required'), findsOneWidget);
      await tapKey(tester, 'visit.finish');
      await tapKey(tester, 'confirm.finish');

      expect(
        (await (db.select(
          db.visits,
        )..where((v) => v.id.equals(visit.id))).getSingle()).status,
        VisitStatus.completed,
      );
      final sent = await saved();
      expect(sent.keys, isNot(contains('promo_period')));
      expect(sent.keys, isNot(contains('promo_photo')));
      expect(sent['promo_present'], false);
      expect(await db.select(db.photos).get(), isEmpty);
      expect((await db.select(db.outbox).get()).map((o) => o.kind), [
        OutboxKind.visit,
      ]);
    },
  );

  testScreens(
    'S2-6: a value outside the limits shows at its question and stops the finish',
    (tester) async {
      await show(tester);
      await startAt(tester, outletA);
      await tapKey(tester, 'block.main');

      await tester.tap(
        inQuestion('promo_present', find.byKey(const Key('answer.no'))),
      );
      await tester.pumpAndSettle();
      await reveal(tester, inQuestion('facings', find.byType(TextField)));
      await tester.enterText(
        inQuestion('facings', find.byType(TextField)),
        '99',
      );
      await tester.pumpAndSettle();
      // A wrong value shows at once; an unanswered one only after «Finish visit».
      expect(
        inQuestion('facings', find.text('Must be at most 50')),
        findsOneWidget,
      );
      expect(find.byKey(const Key('question.error')), findsOneWidget);

      await tester.pageBack();
      await tester.pumpAndSettle();
      await tapKey(tester, 'visit.finish');
      expect(find.text('Main → Facings'), findsOneWidget);
      expect(find.text('Must be at most 50'), findsOneWidget);
      expect(find.text('Main → Price'), findsOneWidget);
      expect(find.text('Main → Features'), findsOneWidget);
      expect(find.text('Finish the visit?'), findsNothing);
      expect(
        (await db.select(db.visits).getSingle()).status,
        VisitStatus.draft,
      );

      await tester.tap(find.text('Main → Price'));
      await tester.pumpAndSettle();
      await reveal(tester, find.byKey(const Key('question.price')));
      expect(inQuestion('price', find.text('Not answered')), findsOneWidget);
    },
  );

  testScreens(
    'R-5: the visit in Russian; the questions stay as the client wrote them',
    (tester) async {
      await show(tester, locale: const Locale('ru'));
      expect(find.text('Мой день'), findsOneWidget);
      await tapKey(tester, 'tab.outlets');
      await tapKey(tester, 'outlet.$outletA');
      expect(find.text('Начать визит'), findsOneWidget);
      await tapKey(tester, 'outlet.start.types_visit');
      expect(find.text('Завершить визит'), findsOneWidget);
      expect(find.textContaining('В визите'), findsOneWidget);

      await tapKey(tester, 'block.main');
      expect(find.text('Обязательный'), findsWidgets);
      expect(inQuestion('promo_present', find.text('Да')), findsOneWidget);
      await tester.tap(
        inQuestion('promo_present', find.byKey(const Key('answer.no'))),
      );
      await tester.pumpAndSettle();
      await reveal(tester, inQuestion('facings', find.byType(TextField)));
      await tester.enterText(
        inQuestion('facings', find.byType(TextField)),
        '99',
      );
      await tester.pumpAndSettle();
      expect(inQuestion('facings', find.text('Не больше 50')), findsOneWidget);

      // pageBack() looks for the English «Back» tooltip.
      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      await tapKey(tester, 'visit.finish');
      expect(find.text('Заполните, чтобы завершить визит'), findsOneWidget);
      // Block and question titles come from the visit form, not the catalogue.
      expect(find.text('Main → Price'), findsOneWidget);
      expect(find.text('Нет ответа'), findsWidgets);
    },
  );

  testScreens('without allow_gallery the slot opens the camera at once', (
    tester,
  ) async {
    // The slice 1 template: photos only from the camera.
    await db
        .update(db.configVersions)
        .write(ConfigVersionsCompanion(document: Value(slice1Config())));
    await show(tester);
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
    await tapKey(tester, 'outlet.start.slice1_visit');
    await tapKey(tester, 'block.before');
    await tapKey(tester, 'photo.add.shelf_photo_before');

    expect(find.byKey(const Key('photo.source.gallery')), findsNothing);
    expect(find.byKey(const Key('camera.preview')), findsOneWidget);
    await tapKey(tester, 'camera.close');
  });

  testScreens('a gallery that fails says so; a cancelled pick adds nothing', (
    tester,
  ) async {
    await show(tester);
    await startAt(tester, outletA);
    await tapKey(tester, 'block.main');
    await tester.tap(
      inQuestion('promo_present', find.byKey(const Key('answer.yes'))),
    );
    await tester.pumpAndSettle();

    gallery.cancel = true;
    await tap(tester, find.byKey(const Key('photo.add.promo_photo')));
    await tester.tap(find.byKey(const Key('photo.source.gallery')));
    await tester.pumpAndSettle();
    expect(await db.select(db.photos).get(), isEmpty);

    gallery
      ..cancel = false
      ..error = StateError('no access');
    await tap(tester, find.byKey(const Key('photo.add.promo_photo')));
    await tester.tap(find.byKey(const Key('photo.source.gallery')));
    await tester.pumpAndSettle();
    expect(find.text('The gallery could not be opened.'), findsOneWidget);
    expect(await db.select(db.photos).get(), isEmpty);
  });

  for (final (platform, sheet) in [
    (TargetPlatform.android, BottomSheet),
    (TargetPlatform.iOS, CupertinoActionSheet),
  ]) {
    testWidgets('«Camera / Gallery» on ${platform.name}', (tester) async {
      PhotoSource? picked;
      var closed = false;
      await tester.pumpWidget(
        MaterialApp(
          localizationsDelegates: AppLocalization.delegates,
          theme: SfaTheme.light().copyWith(platform: platform),
          home: Builder(
            builder: (context) => TextButton(
              onPressed: () async {
                picked = await choosePhotoSource(context);
                closed = true;
              },
              child: const Text('Add'),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Add'));
      await tester.pumpAndSettle();
      expect(find.byType(sheet), findsOneWidget);
      await tester.tap(find.byKey(const Key('photo.source.gallery')));
      await tester.pumpAndSettle();
      expect((closed, picked), (true, PhotoSource.gallery));
    });
  }
}
