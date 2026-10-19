import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/visit/start_visit.dart';
import 'package:sfa/features/visit/visit_bloc.dart';
import 'package:sfa/photos/gallery.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../helpers/fake_api.dart' show projectId;
import '../helpers/field_harness.dart';
import '../helpers/types_config.dart';

/// Task 2.12: conditions and every question type in the visit BLoC (S2-4, S2-6, S2-9).
void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeGallery gallery;
  late FieldWork work;
  // The visit date is the outlet's local date (ADR-0025 п. 1).
  final now = DateTime.utc(2026, 10, 18, 21, 30);

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_conditions_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c6' * 32);
    await seedField(db, config: typesConfig());
    await (db.update(db.outlets)..where((o) => o.id.equals(outletB))).write(
      const OutletsCompanion(channel: Value('hyper')),
    );
    gallery = FakeGallery(dir);
    work = fieldWork(db, dir, gallery: gallery, clock: () => now);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<VisitBloc> open({String outlet = outletA}) async {
    final session = Session(
      user: (await db.select(db.users).getSingle()),
      project: (await db.select(db.projects).getSingle()),
    );
    final config = (await work.data.currentConfig(projectId))!;
    final id = await startVisit(
      work,
      session: session,
      outlet: (await work.data.outlet(outlet))!,
      config: config,
      template: config.config.templates.single,
    );
    final bloc = VisitBloc(work, id)..add(const VisitOpened());
    await bloc.stream.firstWhere((s) => s.stage == VisitStage.open);
    return bloc;
  }

  Future<VisitState> until(VisitBloc bloc, bool Function(VisitState) test) =>
      test(bloc.state)
      ? Future.value(bloc.state)
      : bloc.stream.firstWhere(test);

  Future<VisitState> answer(VisitBloc bloc, String key, Object? value) {
    bloc.add(AnswerChanged(key, value));
    return until(
      bloc,
      (s) => jsonEncode(s.content!.answers[key]) == jsonEncode(value),
    );
  }

  Future<void> fillRequired(VisitBloc bloc) async {
    await answer(bloc, 'facings', 4);
    await answer(bloc, 'price', '4.99');
    bloc.add(const AnswerChanged('features', ['x', 'y']));
    await until(bloc, (s) => s.content!.answers['features'] != null);
  }

  test(
    'the context: outlet attributes and the visit date in its zone',
    () async {
      final bloc = await open(outlet: outletB);

      expect(bloc.state.context.outlet, {'city': 'Warsaw', 'channel': 'hyper'});
      // 21:30 UTC is 23:30 in Warsaw: still 18 October.
      expect(bloc.state.context.date, '2026-10-18');
      expect(bloc.state.currency, 'PLN');
      await bloc.close();
    },
  );

  test('S2-4: a block shows only where its condition holds', () async {
    final a = await open();
    expect(a.state.visibility['hyper'], isFalse);
    a.add(const FinishRequested());
    var state = await until(a, (s) => s.gaps != null);
    expect(state.gaps!.where((g) => g.block.key == 'hyper'), isEmpty);
    await a.close();

    final b = await open(outlet: outletB);
    expect(b.state.visibility['hyper'], isTrue);
    b.add(const FinishRequested());
    state = await until(b, (s) => s.gaps != null);
    expect(
      state.gaps!.where((g) => g.block.key == 'hyper').map((g) => g.code),
      [AnswerErrorCode.required],
    );
    await b.close();
  });

  test('S2-4: a question hidden again is not required and its answer and photos do not reach the outbox', () async {
    final bloc = await open();
    expect(bloc.state.visibility['promo_period'], isFalse);

    await answer(bloc, 'promo_present', true);
    expect(bloc.state.visibility['promo_period'], isTrue);
    bloc.add(
      const AnswerChanged('promo_period', {
        'from': '2026-10-01',
        'to': '2026-10-14',
      }),
    );
    await until(bloc, (s) => s.content!.answers['promo_period'] != null);
    bloc.add(
      PhotoTaken(
        'promo_photo',
        (await gallery.pick())!,
        source: PhotoSource.gallery,
      ),
    );
    final withPhoto = await until(
      bloc,
      (s) => s.content!.photos['promo_photo']?.length == 1,
    );
    final photoFile = withPhoto.content!.photos['promo_photo']!.single.filePath;

    await answer(bloc, 'promo_present', false);
    expect(bloc.state.visibility['promo_period'], isFalse);
    expect(bloc.state.visibility['promo_photo'], isFalse);
    await fillRequired(bloc);

    bloc.add(const FinishRequested());
    final state = await until(bloc, (s) => s.stage == VisitStage.confirming);
    expect(state.gaps, isEmpty);
    bloc.add(const FinishConfirmed());
    await until(bloc, (s) => s.stage == VisitStage.finished);

    final answers = await db.select(db.answers).get();
    expect(answers.map((a) => a.questionKey), isNot(contains('promo_period')));
    expect(answers.map((a) => a.questionKey), isNot(contains('promo_photo')));
    expect(await db.select(db.photos).get(), isEmpty);
    expect(File(photoFile).existsSync(), isFalse);
    final outbox = await db.select(db.outbox).get();
    expect(outbox.map((o) => o.kind), [OutboxKind.visit]);
    await bloc.close();
  });

  test('S2-6: values outside the limits are errors at once', () async {
    final bloc = await open();
    await answer(bloc, 'promo_present', true);

    Future<List<AnswerErrorCode>> codes(String key, Object? value) async {
      final state = await answer(bloc, key, value);
      return [
        for (final e in state.errors)
          if (e.key == key) e.code,
      ];
    }

    // «-30d» counts from the visit date, 18 October.
    expect(
      await codes('promo_period', {'from': '2026-09-17', 'to': '2026-09-20'}),
      [AnswerErrorCode.tooSmall],
    );
    expect(
      await codes('promo_period', {'from': '2026-09-18', 'to': '2026-10-19'}),
      [AnswerErrorCode.periodTooLong],
    );
    expect(
      await codes('promo_period', {'from': '2026-10-02', 'to': '2026-10-01'}),
      [AnswerErrorCode.invalidRange],
    );
    expect(await codes('facings', 51), [AnswerErrorCode.tooLarge]);
    expect(await codes('facings', 2.5), [AnswerErrorCode.invalidValue]);
    expect(await codes('price', '0.00'), [AnswerErrorCode.tooSmall]);
    expect(await codes('note', 'more than ten'), [AnswerErrorCode.tooLong]);
    expect(await codes('features', ['x']), [AnswerErrorCode.tooFew]);
    expect(await codes('audit_date', '2026-10-19'), [AnswerErrorCode.tooLarge]);
    expect(await codes('audit_date', '2026-10-10'), [AnswerErrorCode.tooSmall]);
    expect(await codes('audit_date', '2026-10-11'), isEmpty);

    bloc.add(const FinishRequested());
    final state = await until(bloc, (s) => s.gaps != null);
    expect(state.stage, VisitStage.open);
    expect(
      state.gaps!.map((g) => (g.question?.key, g.code)),
      containsAll([
        ('promo_period', AnswerErrorCode.invalidRange),
        ('facings', AnswerErrorCode.invalidValue),
        ('features', AnswerErrorCode.tooFew),
      ]),
    );
    await bloc.close();
  });

  test('a cleared answer is no answer', () async {
    final bloc = await open();
    await answer(bloc, 'note', 'hello');
    bloc.add(const AnswerChanged('note', null));
    final state = await until(
      bloc,
      (s) => !s.content!.answers.containsKey('note'),
    );
    expect(state.errors.where((e) => e.key == 'note'), isEmpty);
    await bloc.close();
  });

  group('S2-9: a photo from the gallery', () {
    test('keeps its EXIF time and source, without a position', () async {
      gallery
        ..takenAt = '2026:10:01 08:00:00'
        ..offset = '+02:00';
      final bloc = await open();
      await answer(bloc, 'promo_present', true);

      bloc.add(
        PhotoTaken(
          'promo_photo',
          (await gallery.pick())!,
          source: PhotoSource.gallery,
        ),
      );
      final state = await until(
        bloc,
        (s) => s.content!.photos['promo_photo']?.length == 1 && !s.isProcessing,
      );

      final photo = state.content!.photos['promo_photo']!.single;
      expect(photo.source, 'gallery');
      expect(
        photo.takenAt.isAtSameMomentAs(DateTime.utc(2026, 10, 1, 6)),
        isTrue,
      );
      expect(photo.latitude, isNull);
      expect(state.content!.answers['promo_photo'], [photo.id]);
      // The picked copy is processed and deleted like a camera shot.
      expect(File(gallery.picked.single).existsSync(), isFalse);
      await bloc.close();
    });

    test('without an EXIF time it is taken now', () async {
      final bloc = await open();
      await answer(bloc, 'promo_present', true);

      bloc.add(
        PhotoTaken(
          'promo_photo',
          (await gallery.pick())!,
          source: PhotoSource.gallery,
        ),
      );
      final state = await until(
        bloc,
        (s) => s.content!.photos['promo_photo']?.length == 1 && !s.isProcessing,
      );

      expect(
        state.content!.photos['promo_photo']!.single.takenAt.isAtSameMomentAs(
          now,
        ),
        isTrue,
      );
      await bloc.close();
    });
  });
}
