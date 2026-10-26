import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show OrderingTerm, Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/visit/start_visit.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/features/visit/visit_bloc.dart';
import 'package:sfa/location/geolocation.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';

void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeLocation location;
  late FakeCamera camera;
  late FieldWork work;
  late List<Object> errors;
  final now = DateTime.utc(2026, 10, 18, 9, 30);

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_visit_bloc_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c4' * 32);
    await seedField(db);
    location = FakeLocation();
    camera = FakeCamera(dir);
    errors = [];
    work = fieldWork(
      db,
      dir,
      location: location,
      camera: camera,
      clock: () => now,
      onError: (e, _) => errors.add(e),
    );
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<String> start({String template = 'slice1_visit'}) async {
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
      template: config.config.templates.firstWhere((t) => t.key == template),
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

  /// Waits until the state, fed by the database, satisfies [test].
  Future<VisitState> until(VisitBloc bloc, bool Function(VisitState) test) =>
      test(bloc.state)
      ? Future.value(bloc.state)
      : bloc.stream.firstWhere(test);

  Future<void> takePhotos(VisitBloc bloc, String question, int n) async {
    final before = bloc.state.content!.photos[question]?.length ?? 0;
    for (var i = 0; i < n; i++) {
      final session = await camera.open();
      bloc.add(PhotoTaken(question, await session.takePicture()));
    }
    await until(
      bloc,
      (s) =>
          (s.content!.photos[question]?.length ?? 0) == before + n &&
          !s.isProcessing,
    );
  }

  test('starting a visit takes the time and the position (S1-6)', () async {
    final id = await start();

    final visit = await (db.select(
      db.visits,
    )..where((v) => v.id.equals(id))).getSingle();
    expect(visit.status, VisitStatus.draft);
    expect(visit.userId, userId);
    expect(visit.templateKey, 'slice1_visit');
    expect(visit.configVersion, 1);
    expect(visit.startedAt.isAtSameMomentAs(now), isTrue);
    expect((visit.startLatitude, visit.startAccuracyM), (52.23, 8));
  });

  test(
    'without access to location the visit starts without coordinates',
    () async {
      location.granted = LocationAccess.refused;

      final id = await start();

      final visit = await (db.select(
        db.visits,
      )..where((v) => v.id.equals(id))).getSingle();
      expect(visit.startLatitude, isNull);
    },
  );

  test(
    'only templates that allow visits outside the plan can start one',
    () async {
      final config = (await work.data.currentConfig(projectId))!;
      final outlet = (await work.data.outlet(outletA))!;
      expect(availableTemplates(config, outlet).map((t) => t.key), [
        'slice1_visit',
        'photo_check',
      ]);
      await db.delete(db.configVersions).go();
      await db
          .into(db.configVersions)
          .insert(
            ConfigVersionsCompanion.insert(
              projectId: projectId,
              version: 1,
              document: slice1Config(unplanned: false),
            ),
          );
      expect(
        availableTemplates((await work.data.currentConfig(projectId))!, outlet),
        isEmpty,
      );
    },
  );

  test('an answer is saved at once and comes back from the database', () async {
    final bloc = await open(await start());

    bloc.add(const AnswerChanged('display_ok', true));
    final state = await until(
      bloc,
      (s) => s.content!.answers['display_ok'] == true,
    );

    expect(state.stage, VisitStage.open);
    final checks = visitProgress(
      state.template!,
      answersOf(state.content!),
    )['checks']!;
    expect((checks.done, checks.total, checks.complete), (1, 1, true));
    await bloc.close();
  });

  test('a photo is processed, stored and added to its answer; deleting removes both', () async {
    final bloc = await open(await start());

    await takePhotos(bloc, 'shelf_photo_before', 2);

    var content = bloc.state.content!;
    final photos = content.photos['shelf_photo_before']!;
    expect(content.answers['shelf_photo_before'], [
      for (final p in photos) p.id,
    ]);
    for (final p in photos) {
      expect(File(p.filePath).existsSync(), isTrue);
      expect(p.filePath, startsWith('${dir.path}/photos/'));
      expect(p.source, 'camera');
      expect(p.status, PhotoStatus.pending);
    }
    // The camera's own files are gone: the original is not kept.
    expect(camera.shots.where((s) => File(s).existsSync()), isEmpty);

    bloc.add(PhotoRemoved(photos.first.id));
    content = (await until(
      bloc,
      (s) => s.content!.photos['shelf_photo_before']!.length == 1,
    )).content!;
    expect(content.answers['shelf_photo_before'], [photos.last.id]);
    expect(File(photos.first.filePath).existsSync(), isFalse);
    await bloc.close();
  });

  test('a shot that cannot be processed is reported and not added', () async {
    work = fieldWork(
      db,
      dir,
      camera: camera,
      clock: () => now,
      processPhoto: (_, _) async =>
          throw const FileSystemException('disk full'),
      onError: (e, _) => errors.add(e),
    );
    final bloc = await open(await start());
    final session = await camera.open();

    bloc.add(PhotoTaken('shelf_photo_before', await session.takePicture()));
    final state = await until(
      bloc,
      (s) => s.photoFailed == 1 && !s.isProcessing,
    );

    expect(state.content!.photos['shelf_photo_before'], isNull);
    expect(errors.single, isA<FileSystemException>());
    await bloc.close();
  });

  test('S1-7: finishing with gaps lists them and does not finish', () async {
    final bloc = await open(await start());

    bloc.add(const FinishRequested());
    final state = await until(bloc, (s) => s.gaps != null);

    expect(state.stage, VisitStage.open);
    expect(
      [for (final g in state.gaps!) (g.block.key, g.question?.key, g.code)],
      [
        ('before', null, AnswerErrorCode.required),
        ('checks', null, AnswerErrorCode.required),
        ('after', null, AnswerErrorCode.required),
      ],
    );
    final visit = await db.select(db.visits).getSingle();
    expect(visit.status, VisitStatus.draft);
    expect(await db.select(db.outbox).get(), isEmpty);

    // The gaps follow the answers.
    bloc.add(const AnswerChanged('price_tags_ok', true));
    final next = await until(
      bloc,
      (s) => s.gaps!.any((g) => g.question?.key == 'display_ok'),
    );
    expect(
      next.gaps!.map((g) => g.block.key),
      containsAll(['before', 'checks', 'after']),
    );
    await bloc.close();
  });

  test(
    'a started block needs its required questions, photos their minimum',
    () async {
      final bloc = await open(await start());
      bloc.add(const AnswerChanged('promo_present', true));
      await until(bloc, (s) => s.content!.answers.containsKey('promo_present'));
      await takePhotos(bloc, 'promo_photo', 1);

      bloc.add(const FinishRequested());
      final state = await until(bloc, (s) => s.gaps != null);

      final promo = state.gaps!.where((g) => g.block.key == 'promo').single;
      expect(
        (promo.question?.key, promo.code),
        ('promo_photo', AnswerErrorCode.tooFew),
      );
      await bloc.close();
    },
  );

  Future<void> fillIn(VisitBloc bloc) async {
    await takePhotos(bloc, 'shelf_photo_before', 1);
    await takePhotos(bloc, 'shelf_photo_after', 1);
    bloc.add(const AnswerChanged('display_ok', false));
    await until(bloc, (s) => s.content!.answers.containsKey('display_ok'));
  }

  test('finishing without gaps asks to confirm, then puts the visit and its photos into the '
      'outbox with the finish position', () async {
    var completed = 0;
    final bloc = await open(
      await start(),
      onCompleted: () async => completed++,
    );
    await fillIn(bloc);

    bloc.add(const FinishRequested());
    await until(bloc, (s) => s.stage == VisitStage.confirming);
    bloc.add(const FinishCancelled());
    await until(bloc, (s) => s.stage == VisitStage.open);
    expect(await db.select(db.outbox).get(), isEmpty);

    location.fix = const GeoPoint(52.24, 21.02, 5);
    bloc.add(const FinishRequested());
    await until(bloc, (s) => s.stage == VisitStage.confirming);
    bloc.add(const FinishConfirmed());
    await until(bloc, (s) => s.stage == VisitStage.finished);
    await pumpEventQueue();

    final visit = await db.select(db.visits).getSingle();
    expect(visit.status, VisitStatus.completed);
    expect(visit.finishedAt!.isAtSameMomentAs(now), isTrue);
    expect((visit.finishLatitude, visit.finishAccuracyM), (52.24, 5));
    final outbox = await db.select(db.outbox).get();
    expect(outbox.map((o) => o.kind), [
      OutboxKind.visit,
      OutboxKind.photo,
      OutboxKind.photo,
    ]);
    expect(completed, 1);

    // Finished: no more changes.
    bloc.add(const AnswerChanged('display_ok', true));
    await pumpEventQueue();
    expect(await db.select(db.answers).get(), hasLength(3));
    await bloc.close();
  });

  test('S1-8: a new bloc after a restart opens the visit with the same answers and photos', () async {
    final id = await start();
    final first = await open(id);
    await fillIn(first);
    final before = first.state.content!;
    await first.close();

    final second = await open(id);

    final after = second.state.content!;
    expect(after.answers, before.answers);
    expect(
      after.photos.map((k, v) => MapEntry(k, v.map((p) => p.id).toList())),
      before.photos.map((k, v) => MapEntry(k, v.map((p) => p.id).toList())),
    );
    expect(second.state.stage, VisitStage.open);
    await second.close();
  });

  test('a visit without its config on the device cannot be opened', () async {
    final id = await start();
    await db.delete(db.configVersions).go();

    final bloc = await open(id);

    expect(bloc.state.stage, VisitStage.missing);
    await bloc.close();
  });

  test('the location log records the photos and the finish with the visit, '
      'thinned (L.5, ADR-0124 p. 2, 4)', () async {
    await db
        .into(db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.settings,
            value: Value(jsonEncode({'location_log_enabled': true})),
          ),
        );
    final id = await start();
    final bloc = await open(id);
    location.fix = const GeoPoint(52.25, 21.03, 4);
    await fillIn(bloc);
    location.fix = const GeoPoint(52.24, 21.02, 5);
    bloc.add(const FinishRequested());
    await until(bloc, (s) => s.stage == VisitStage.confirming);
    bloc.add(const FinishConfirmed());
    await until(bloc, (s) => s.stage == VisitStage.finished);
    await pumpEventQueue();

    final points = await (db.select(
      db.locationPoints,
    )..orderBy([(p) => OrderingTerm.asc(p.id)])).get();
    // Two photos at one place in the same minute: one point.
    expect(
      [for (final p in points) (p.source, p.visitId, p.latitude)],
      [
        ('visit_start', id, 52.23),
        ('photo', id, 52.25),
        ('visit_finish', id, 52.24),
      ],
    );
    await bloc.close();
  });

  test('a photo keeps the position taken with it', () async {
    final bloc = await open(await start());
    location.fix = const GeoPoint(52.25, 21.03, 4);

    await takePhotos(bloc, 'shelf_photo_before', 1);

    final photo = await db.select(db.photos).getSingle();
    expect(
      (photo.latitude, photo.longitude, photo.accuracyM),
      (52.25, 21.03, 4),
    );
    await bloc.close();
  });

  test(
    'with a silent GPS a photo is saved without coordinates, not held back',
    () async {
      final bloc = await open(await start());
      location.fix = null;

      await takePhotos(bloc, 'shelf_photo_before', 1);

      final photo = await db.select(db.photos).getSingle();
      expect(
        (photo.latitude, photo.longitude, photo.accuracyM),
        (null, null, null),
      );
      await bloc.close();
    },
    timeout: const Timeout(Duration(seconds: 30)),
  );

  test('a failed shot leaves no files behind', () async {
    work = fieldWork(
      db,
      dir,
      camera: camera,
      clock: () => now,
      processPhoto: (_, target) async {
        File('$target.part').writeAsBytesSync([1]);
        throw const FileSystemException('disk full');
      },
      onError: (e, _) => errors.add(e),
    );
    final bloc = await open(await start());
    final shot = await (await camera.open()).takePicture();

    bloc.add(PhotoTaken('shelf_photo_before', shot));
    await until(bloc, (s) => s.photoFailed == 1 && !s.isProcessing);

    expect(File(shot).existsSync(), isFalse);
    final photos = Directory('${dir.path}/photos');
    expect(
      photos.existsSync() ? photos.listSync() : const <FileSystemEntity>[],
      isEmpty,
    );
    await bloc.close();
  });

  test('only a finish check counts: answers after it update the gaps, not the checks', () async {
    final bloc = await open(await start());
    bloc.add(const FinishRequested());
    await until(bloc, (s) => s.checks == 1);

    bloc.add(const AnswerChanged('display_ok', true));
    final state = await until(
      bloc,
      (s) => s.content!.answers['display_ok'] == true,
    );

    expect(state.checks, 1);
    expect(state.gaps!.any((g) => g.block.key == 'checks'), isFalse);
    bloc.add(const FinishRequested());
    await until(bloc, (s) => s.checks == 2);
    await bloc.close();
  });

  test('a visit that cannot be closed stays open and says so', () async {
    work = fieldWork(
      db,
      dir,
      location: location,
      camera: camera,
      clock: () => now,
      visits: _FailingStore(db, clock: () => now),
      onError: (e, _) => errors.add(e),
    );
    var completed = 0;
    final bloc = await open(
      await start(),
      onCompleted: () async => completed++,
    );
    await fillIn(bloc);
    bloc.add(const FinishRequested());
    await until(bloc, (s) => s.stage == VisitStage.confirming);

    bloc.add(const FinishConfirmed());
    final state = await until(bloc, (s) => s.finishFailed == 1);

    expect(state.stage, VisitStage.open);
    expect(errors.single, isA<StateError>());
    expect(completed, 0);
    expect((await db.select(db.visits).getSingle()).status, VisitStatus.draft);
    await bloc.close();
  });
}

class _FailingStore extends VisitStore {
  _FailingStore(super.db, {super.clock});

  @override
  Future<List<String>> complete(
    String visitId, {
    required DateTime finishedAt,
    GeoPoint? finish,
    Set<HiddenAnswer> hidden = const {},
  }) async => throw StateError('disk full');
}
