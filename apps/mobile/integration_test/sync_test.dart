// Integration tests of task 1.8 on a device or emulator against the API and MinIO in containers
// (integration_test/stack.sh): a day offline, a break at every step of a session, retries, photos
// after their visit. Scenarios S1-M1, S1-M2, S1-5.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/sync_test.dart --dart-define-from-file=integration_test/stack.json
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/features/visit/start_visit.dart';

import '../test/helpers/field_harness.dart';
import 'sync_stack.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Stack stack;

  setUp(() async => stack = await Stack.create());
  tearDown(() => stack.dispose());

  test(
    'S1-M1: pull, then the visit, then its photo; outlets and config arrive',
    () async {
      final (visitId, photoId) = await stack.finishVisit();

      await stack.sync.sync();

      final log = [
        for (final line in stack.api.log)
          line.replaceAll(RegExp(r'[0-9a-f-]{36}'), '<id>'),
      ];
      expect(log, [
        'POST /api/mobile/v1/projects/<id>/sync/pull',
        'GET /api/mobile/v1/projects/<id>/config/1',
        'PUT /api/mobile/v1/projects/<id>/visits/<id>',
        for (var i = 0; i < 2; i++) ...[
          'POST /api/mobile/v1/projects/<id>/photos/<id>/upload-url',
          'POST /api/mobile/v1/projects/<id>/photos/<id>/complete',
        ],
      ]);
      expect(stack.storage.log, [startsWith('PUT '), startsWith('PUT ')]);
      final outlets = await stack.db.select(stack.db.outlets).get();
      expect(outlets.single.id, outletId);
      expect(
        await stack.db.select(stack.db.configVersions).get(),
        hasLength(1),
      );
      expect((await stack.visit(visitId)).status, VisitStatus.accepted);
      final photo = await stack.photo(photoId);
      expect(photo.status, PhotoStatus.uploaded);
      expect(File(photo.filePath).existsSync(), isFalse);
      expect(await stack.outboxSize(), 0);
    },
  );

  test('2.11, S2-M1: SKU arrive by pull; a visit with a per_product block reaches the server with '
      'its snapshot and context', () async {
    await stack.sync.sync();

    expect(await stack.db.select(stack.db.products).get(), hasLength(2));
    final data = FieldData(stack.db);
    expect(await data.skuComplete(1), isTrue);
    final items = (await data.assortment('it_core', outletId))!;
    expect(
      [for (final i in items) i.name],
      ['Integration Cola', 'Integration Juice'],
    );

    // The start as the outlet card makes it: the snapshot in the visit-creation transaction.
    final stored = (await stack.db.loadSession())!;
    final work = fieldWork(
      stack.db,
      stack.dir,
      location: FakeLocation(),
      camera: FakeCamera(stack.dir),
    );
    final config = (await data.currentConfig(stored.$2.id))!;
    final visitId = await startVisit(
      work,
      session: Session(user: stored.$1, project: stored.$2),
      outlet: (await data.outlet(outletId))!,
      config: config,
      template: config.config.templates.firstWhere((t) => t.key == 'sku_visit'),
    );
    expect(
      await (stack.db.select(
        stack.db.visitProducts,
      )..where((p) => p.visitId.equals(visitId))).get(),
      hasLength(2),
    );
    final now = DateTime.now();
    await stack.visits.complete(visitId, finishedAt: now);
    stack.api.log.clear();

    await stack.sync.sync(upOnly: true);

    expect((await stack.visit(visitId)).status, VisitStatus.accepted);
  });

  test('S1-5: a day without network keeps everything; the first session with network sends it', () async {
    stack.api.rule = (_) => Break.request;
    stack.storage.rule = (_) => Break.request;
    final first = await stack.finishVisit();
    final second = await stack.finishVisit();

    await stack.sync.sync();
    await stack.sync.sync(manual: true);

    expect(await stack.outboxSize(), 6);
    for (final (_, photoId) in [first, second]) {
      expect(File((await stack.photo(photoId)).filePath).existsSync(), isTrue);
    }

    stack.api.rule = null;
    stack.storage.rule = null;
    await stack.sync.sync(manual: true);

    for (final (visitId, photoId) in [first, second]) {
      expect((await stack.visit(visitId)).status, VisitStatus.accepted);
      expect((await stack.photo(photoId)).status, PhotoStatus.uploaded);
    }
    expect(await stack.outboxSize(), 0);
  });

  // S1-M2: a break at every step, before the server and after it; the next session completes
  // without loss or duplicates (the API answers a repeat as a repeat).
  final steps = <String, bool Function(RequestOptions)>{
    'pull': (r) => r.path.endsWith('/sync/pull'),
    'config': (r) => r.path.contains('/config/'),
    'visit': (r) => r.path.contains('/visits/'),
    'upload-url': (r) => r.path.endsWith('/upload-url'),
    'complete': (r) => r.path.endsWith('/complete'),
  };
  for (final MapEntry(key: step, value: matches) in steps.entries) {
    for (final fault in Break.values) {
      test('S1-M2: break at $step (${fault.name}) loses nothing', () async {
        final (visitId, photoId) = await stack.finishVisit();
        stack.api.rule = (r) => matches(r) ? fault : null;

        await stack.sync.sync();

        final photo = await stack.photo(photoId);
        if (photo.status != PhotoStatus.uploaded) {
          expect(File(photo.filePath).existsSync(), isTrue);
          expect(await stack.outboxSize(), greaterThan(0));
        }
        stack.api.rule = null;
        await stack.sync.sync(manual: true);

        expect((await stack.visit(visitId)).status, VisitStatus.accepted);
        expect((await stack.photo(photoId)).status, PhotoStatus.uploaded);
        expect(await stack.outboxSize(), 0);
        expect(await stack.db.select(stack.db.outlets).get(), hasLength(1));
      });
    }
  }

  for (final fault in Break.values) {
    test(
      'S1-M2: break at the storage PUT (${fault.name}) uploads again',
      () async {
        final (visitId, photoId) = await stack.finishVisit();
        stack.storage.rule = (_) => fault;

        await stack.sync.sync();

        expect((await stack.visit(visitId)).status, VisitStatus.accepted);
        expect((await stack.photo(photoId)).status, PhotoStatus.pending);
        stack.storage.rule = null;
        await stack.sync.sync(manual: true);

        expect((await stack.photo(photoId)).status, PhotoStatus.uploaded);
        expect(await stack.outboxSize(), 0);
      },
    );
  }

  test(
    'a visit that the server rejects stays on the device with its photo',
    () async {
      final (visitId, photoId) = await stack.finishVisit();
      // An answer to an unknown question: 422 invalid_answers.
      await (stack.db.update(stack.db.answers)..where(
            (a) =>
                a.visitId.equals(visitId) & a.questionKey.equals('display_ok'),
          ))
          .write(
            const AnswersCompanion(questionKey: Value('no_such_question')),
          );

      await stack.sync.sync();

      final visit = await stack.visit(visitId);
      expect(visit.status, VisitStatus.rejected);
      expect(visit.rejection, 'invalid_answers');
      final photo = await stack.photo(photoId);
      expect(photo.status, PhotoStatus.rejected);
      expect(File(photo.filePath).existsSync(), isTrue);
      expect(await stack.outboxSize(), 0);
    },
  );
}
