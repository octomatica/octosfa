import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/features/visit/start_visit.dart';
import 'package:sfa/features/visit/visit_bloc.dart';

import '../helpers/closing.dart';
import '../helpers/fake_api.dart' show projectId;
import '../helpers/fake_monotonic.dart';
import '../helpers/field_harness.dart';

// Task 3.11, ADR-0047: «Cancel visit» and «Edit» in the visit BLoC (S3-4, S3-5), the duration (Г4).

void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeCamera camera;
  late FakeMonotonic monotonic;
  late FieldWork work;
  late List<Object> errors;
  // 11:30 in Warsaw: the edit window of a visit of today ends at 22:00 UTC (midnight in Warsaw).
  late DateTime now;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_visit_closing_bloc_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c8' * 32);
    await seedField(db, config: quickConfig());
    await seedSettings(db);
    now = DateTime.utc(2026, 10, 18, 9, 30);
    camera = FakeCamera(dir);
    monotonic = FakeMonotonic();
    errors = [];
    work = fieldWork(
      db,
      dir,
      camera: camera,
      clock: () => now,
      onError: (e, _) => errors.add(e),
      visits: VisitStore(db, clock: () => now, monotonic: monotonic),
    );
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<String> start() async {
    final session = Session(
      user: (await db.select(db.users).getSingle()),
      project: (await db.select(db.projects).getSingle()),
    );
    final config = (await work.data.currentConfig(projectId))!;
    return startVisit(
      work,
      session: session,
      outlet: (await work.data.outlet(outletA))!,
      config: config,
      template: config.config.templates.single,
    );
  }

  Future<VisitBloc> open(
    String id, {
    Future<void> Function()? onCompleted,
  }) async {
    final bloc = VisitBloc(work, id, onCompleted: onCompleted)
      ..add(const VisitOpened());
    await bloc.stream.firstWhere((s) => s.stage != VisitStage.loading);
    return bloc;
  }

  Future<VisitState> until(VisitBloc bloc, bool Function(VisitState) test) =>
      test(bloc.state)
      ? Future.value(bloc.state)
      : bloc.stream.firstWhere(test);

  Future<VisitRow> visit(String id) =>
      (db.select(db.visits)..where((v) => v.id.equals(id))).getSingle();

  Future<void> takePhotos(VisitBloc bloc, int n) async {
    for (var i = 0; i < n; i++) {
      final session = await camera.open();
      bloc.add(PhotoTaken('shelf', await session.takePicture()));
    }
    await until(
      bloc,
      (s) => (s.content!.photos['shelf']?.length ?? 0) == n && !s.isProcessing,
    );
  }

  /// A visit answered and finished through the BLoC.
  Future<String> finished() async {
    final id = await start();
    final bloc = await open(id);
    bloc.add(const AnswerChanged('ok', true));
    await until(bloc, (s) => s.content!.answers['ok'] == true);
    bloc.add(const FinishRequested());
    await until(bloc, (s) => s.stage == VisitStage.confirming);
    bloc.add(const FinishConfirmed());
    await until(bloc, (s) => s.stage == VisitStage.finished);
    await bloc.close();
    return id;
  }

  group('cancel (S3-4)', () {
    test('the reasons of the project come with the visit, deactivated ones '
        'too', () async {
      final bloc = await open(await start());
      expect(
        [for (final r in bloc.state.cancelReasons) (r.key, r.active)],
        [('no_access', true), ('outlet_closed', true), ('old_reason', false)],
      );
      await bloc.close();
    });

    test('cancelling deletes the photos from the phone, keeps the reason and '
        'the time in the visit, closes the visit and sends it', () async {
      final id = await start();
      var sent = 0;
      final bloc = await open(id, onCompleted: () async => sent++);
      await takePhotos(bloc, 2);
      final files = [
        for (final p in bloc.state.content!.photos['shelf']!) p.filePath,
      ];
      expect(files.every((f) => File(f).existsSync()), isTrue);
      monotonic.advance(const Duration(minutes: 7));

      bloc.add(const CancelConfirmed('outlet_closed', comment: 'Inventory'));
      await until(bloc, (s) => s.stage == VisitStage.finished);

      expect(files.any((f) => File(f).existsSync()), isFalse);
      final v = await visit(id);
      expect(v.cancelReason, 'outlet_closed');
      expect(v.cancelComment, 'Inventory');
      expect(v.cancelledAt!.isAtSameMomentAs(now), isTrue);
      expect(v.durationMs, 7 * 60000);
      expect(sent, 1);
      expect(await db.select(db.photos).get(), isEmpty);
      // The outlet is free for a new visit (S3-4).
      expect(await work.data.draftOf(v.userId), isNull);
      await bloc.close();
    });

    test('a failure keeps the visit open and says so', () async {
      final id = await start();
      final bloc = await open(id);
      await db.customStatement('DROP TABLE outbox');

      bloc.add(const CancelConfirmed('outlet_closed'));
      final state = await until(bloc, (s) => s.cancelFailed == 1);

      expect(state.stage, VisitStage.open);
      expect(errors, hasLength(1));
      expect((await visit(id)).cancelledAt, isNull);
      await bloc.close();
    });

    test('a visit being finished is not cancelled', () async {
      final id = await start();
      final bloc = await open(id);
      bloc.add(const AnswerChanged('ok', true));
      await until(bloc, (s) => s.content!.answers['ok'] == true);
      bloc.add(const FinishRequested());
      await until(bloc, (s) => s.stage == VisitStage.confirming);

      bloc.add(const CancelConfirmed('outlet_closed'));
      bloc.add(const FinishConfirmed());
      await until(bloc, (s) => s.stage == VisitStage.finished);

      expect((await visit(id)).cancelledAt, isNull);
      await bloc.close();
    });
  });

  group('correction (S3-5)', () {
    test('a finished visit opens for reading, with «Edit» until the end of '
        'the visit day in the outlet zone', () async {
      final id = await finished();
      final bloc = await open(id);

      expect(bloc.state.stage, VisitStage.viewing);
      expect(bloc.state.isEditable, isFalse);
      expect(
        bloc.state.editUntil!.isAtSameMomentAs(DateTime.utc(2026, 10, 18, 22)),
        isTrue,
      );
      expect(bloc.state.canEdit(now), isTrue);
      expect(bloc.state.canEdit(DateTime.utc(2026, 10, 18, 22, 0, 1)), isFalse);

      // Answers of a visit being read do not change.
      bloc.add(const AnswerChanged('ok', false));
      await Future<void>.delayed(Duration.zero);
      expect(await db.select(db.answers).get(), hasLength(1));
      await bloc.close();
    });

    test('«Edit» reopens it as revision 2, checked again and finished as a '
        'correction without a new finish', () async {
      final id = await finished();
      final first = await visit(id);
      now = now.add(const Duration(hours: 3));
      final bloc = await open(id);

      bloc.add(const EditRequested());
      await until(bloc, (s) => s.stage == VisitStage.open);
      expect(bloc.state.isCorrection, isTrue);
      expect((await visit(id)).revision, 2);

      // Checked again: a required answer removed is a gap (RFC-4 «Завершение»).
      bloc.add(const AnswerChanged('ok', null));
      await until(bloc, (s) => s.content!.answers['ok'] == null);
      bloc.add(const FinishRequested());
      final checked = await until(bloc, (s) => s.checks == 1);
      expect(checked.gaps, isNotEmpty);
      bloc.add(const AnswerChanged('ok', false));
      await until(bloc, (s) => s.content!.answers['ok'] == false);
      bloc.add(const FinishRequested());
      await until(bloc, (s) => s.stage == VisitStage.confirming);
      bloc.add(const FinishConfirmed());
      await until(bloc, (s) => s.stage == VisitStage.finished);

      final v = await visit(id);
      expect((v.status, v.revision), (VisitStatus.completed, 2));
      expect(v.correctedAt!.isAtSameMomentAs(now), isTrue);
      expect(v.finishedAt, first.finishedAt);
      expect(v.durationMs, first.durationMs);
      await bloc.close();
    });

    test('after the window the visit stays read-only', () async {
      final id = await finished();
      now = DateTime.utc(2026, 10, 18, 22, 1);
      final bloc = await open(id);

      expect(bloc.state.canEdit(now), isFalse);
      bloc.add(const EditRequested());
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(bloc.state.stage, VisitStage.viewing);
      expect((await visit(id)).revision, 1);
      await bloc.close();
    });

    test('the window of the project adds its hours after midnight', () async {
      await seedSettings(db, editWindowHours: 6);
      final id = await finished();
      final bloc = await open(id);
      expect(
        bloc.state.editUntil!.isAtSameMomentAs(DateTime.utc(2026, 10, 19, 4)),
        isTrue,
      );
      await bloc.close();
    });

    test('a cancelled or rejected visit is not edited', () async {
      final id = await start();
      final cancelling = await open(id);
      cancelling.add(const CancelConfirmed('no_access'));
      await until(cancelling, (s) => s.stage == VisitStage.finished);
      await cancelling.close();

      final bloc = await open(id);
      expect(bloc.state.stage, VisitStage.viewing);
      expect(bloc.state.canEdit(now), isFalse);
      await bloc.close();

      final other = await finished();
      await (db.update(db.visits)..where((v) => v.id.equals(other))).write(
        const VisitsCompanion(status: Value(VisitStatus.rejected)),
      );
      final rejected = await open(other);
      expect(rejected.state.canEdit(now), isFalse);
      await rejected.close();
    });

    test('a correction is not cancelled', () async {
      final id = await finished();
      final bloc = await open(id);
      bloc.add(const EditRequested());
      await until(bloc, (s) => s.stage == VisitStage.open);

      bloc.add(const CancelConfirmed('outlet_closed'));
      await Future<void>.delayed(const Duration(milliseconds: 50));

      expect(bloc.state.stage, VisitStage.open);
      expect((await visit(id)).cancelledAt, isNull);
      await bloc.close();
    });
  });

  test('opening a draft and the app going to the background are checkpoints '
      'of the time in the visit (Г4)', () async {
    final id = await start();
    monotonic.advance(const Duration(minutes: 3));
    final bloc = await open(id);
    expect((await visit(id)).durationMs, 3 * 60000);

    monotonic.advance(const Duration(minutes: 2));
    bloc.add(const VisitClockCheckpoint());
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect((await visit(id)).durationMs, 5 * 60000);
    await bloc.close();
  });
}
