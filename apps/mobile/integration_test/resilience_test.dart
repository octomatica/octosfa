// Integration tests of task 3.14 on a device or emulator against the API and MinIO in containers
// (integration_test/stack.sh): the app is killed at every step of a sync session — pull, config,
// visit, upload-url, file PUT, complete, a correction, a cancellation — before the request reaches
// the server and after the server took it, then started again over the same database and files;
// and a day in airplane mode (S3-1). What counts is what the server holds at the end: exactly the
// visits of the test, each once, with its latest revision and all its photos (S3-R1, RFC-1
// «Решение и цели»). A dropped connection at every step is sync_test.dart (S1-M2).
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/resilience_test.dart --dart-define-from-file=integration_test/stack.json
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/visit/visit_context.dart' show loadTimeZones;
import 'package:timezone/timezone.dart' as tz;

import 'sync_stack.dart';

/// Requests of a session to the API, by step.
final _steps = <String, bool Function(RequestOptions)>{
  'pull': (r) => r.path.endsWith('/sync/pull'),
  'config': (r) => r.path.contains('/config/'),
  'visit': (r) => r.path.contains('/visits/'),
  'upload-url': (r) => r.path.endsWith('/upload-url'),
  'complete': (r) => r.path.endsWith('/complete'),
};

/// The presigned PUT of a photo file to the storage.
const _filePut = 'file PUT';

/// Visits of a test that corrects one start this long before it finishes: a minute, not a quarter of
/// an hour, keeps the time around midnight [awayFromMidnight] waits through short.
const _correctedAgo = Duration(minutes: 1);

/// A test that waits for [awayFromMidnight]: up to 7 minutes, more than a test's default 30 s.
const _nearMidnight = Timeout(Duration(minutes: 10));

/// Waits, a few minutes at most, until midnight at the outlet of the stand (Europe/Warsaw,
/// stack.sh) is far enough on both sides: a visit started [_correctedAgo] ago and its correction
/// within the next 5 minutes fall on one local day, inside the edit window of the server (ADR-0040
/// p. 3, `edit_window_hours` 0).
Future<void> awayFromMidnight() async {
  const before = Duration(minutes: 5);
  const after = Duration(minutes: 2);
  loadTimeZones();
  final now = tz.TZDateTime.now(tz.getLocation('Europe/Warsaw'));
  final sinceMidnight = Duration(
    hours: now.hour,
    minutes: now.minute,
    seconds: now.second,
  );
  final toMidnight = const Duration(days: 1) - sinceMidnight;
  if (sinceMidnight < after) {
    await Future<void>.delayed(after - sinceMidnight);
  } else if (toMidnight < before) {
    await Future<void>.delayed(toMidnight + after);
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Stack stack;
  late Server server;
  late Set<String> before;

  setUpAll(() async {
    expect(
      [apiBaseUrl, fieldWorker, password, outletId, projectAdmin],
      everyElement(isNotEmpty),
      reason: 'run with --dart-define-from-file=integration_test/stack.json',
    );
    server = await Server.signIn();
  });
  tearDownAll(() => server.close());

  setUp(() async {
    stack = await Stack.create();
    before = await server.visitIds(await stack.projectId, await stack.userId);
  });
  tearDown(() => stack.dispose());

  /// Kills the app at the first request of [step] in a session: before it reaches the server
  /// ([Break.request]) or after the server took it ([Break.answer]). Then the app starts again.
  Future<void> killAt(String step, Break fault, {bool upOnly = false}) async {
    final put = step == _filePut;
    final matches = put ? (RequestOptions _) => true : _steps[step]!;
    stack = await stack.killDuringSession(
      put ? stack.storage : stack.api,
      (r) => matches(r) ? fault : null,
      upOnly: upOnly,
    );
  }

  /// The server got exactly [visits] from this test: none twice, none lost, nothing else.
  Future<void> expectExactlyOnServer(Iterable<String> visits) async {
    final now = await server.visitIds(
      await stack.projectId,
      await stack.userId,
    );
    expect(now.difference(before), unorderedEquals(visits));
  }

  /// Visit [visitId] is accepted on the phone at [revision] with every photo uploaded and its file
  /// deleted, and the server holds that revision with exactly those photos, all uploaded.
  Future<Map<String, dynamic>> expectDelivered(
    String visitId, {
    int revision = 1,
  }) async {
    final local = await stack.visit(visitId);
    expect(local.status, VisitStatus.accepted, reason: '${local.rejection}');
    expect(local.revision, revision);
    final photos = await stack.photosOf(visitId);
    for (final p in photos) {
      expect(p.status, PhotoStatus.uploaded, reason: 'photo ${p.id}');
      expect(File(p.filePath).existsSync(), isFalse);
    }
    final card = await server.visit(await stack.projectId, visitId);
    expect(card['revision'], revision);
    expect(
      card['status'],
      local.cancelledAt == null ? 'completed' : 'cancelled',
    );
    expect(card['corrected_at'] != null, revision > 1);
    final onServer = {
      for (final p in card['photos'] as List)
        (p as Map)['id'] as String: p['status'],
    };
    expect(onServer.keys, unorderedEquals([for (final p in photos) p.id]));
    expect(onServer.values, everyElement('uploaded'));
    if (local.cancelledAt == null) {
      // The answers of that revision: a correction turns the display check to «no».
      final answers = {
        for (final a in card['answers'] as List)
          (a as Map)['question_key'] as String: a['value'],
      };
      expect(answers['display_ok'], revision == 1);
    }
    return card;
  }

  Future<void> expectCancelledOnServer(String visitId) async {
    final card = await expectDelivered(visitId);
    expect(card['status'], 'cancelled');
    expect((card['cancel_reason'] as Map)['key'], 'outlet_closed');
    expect(card['photos'], isEmpty);
    expect(await stack.photosOf(visitId), isEmpty);
  }

  group('S3-R1: killed at every step of a session', () {
    for (final step in [..._steps.keys, _filePut]) {
      for (final fault in Break.values) {
        test('a new visit, killed at $step (${fault.name})', () async {
          final (visitId, _) = await stack.finishVisit();

          await killAt(step, fault);
          await stack.sync.sync();

          await expectDelivered(visitId);
          expect(await stack.outboxSize(), 0);
          expect(await stack.db.select(stack.db.outlets).get(), hasLength(1));
          await expectExactlyOnServer([visitId]);
        });
      }
    }

    for (final step in ['visit', 'upload-url', _filePut, 'complete']) {
      for (final fault in Break.values) {
        test('a correction, killed at $step (${fault.name})', () async {
          await awayFromMidnight();
          final (visitId, _) = await stack.finishVisit(
            startedAgo: _correctedAgo,
          );
          await stack.sync.sync();
          await expectDelivered(visitId);
          final added = await stack.correct(visitId);

          await killAt(step, fault, upOnly: true);
          await stack.sync.sync();

          final card = await expectDelivered(visitId, revision: 2);
          expect([
            for (final p in card['photos'] as List) (p as Map)['id'],
          ], contains(added));
          expect(await stack.outboxSize(), 0);
          await expectExactlyOnServer([visitId]);
        }, timeout: _nearMidnight);
      }
    }

    test('revision 1 taken by the server, the answer lost with the app, then corrected '
        'before the next session', () async {
      await awayFromMidnight();
      final (visitId, _) = await stack.finishVisit(startedAgo: _correctedAgo);

      await killAt('visit', Break.answer, upOnly: true);
      // The phone does not know the server has revision 1: the worker edits it offline.
      expect((await stack.visit(visitId)).status, VisitStatus.completed);
      await stack.correct(visitId);
      await stack.sync.sync();

      final card = await expectDelivered(visitId, revision: 2);
      expect(card['photos'], hasLength(3));
      expect(await stack.outboxSize(), 0);
      await expectExactlyOnServer([visitId]);
    }, timeout: _nearMidnight);

    for (final fault in Break.values) {
      test('a cancellation, killed at visit (${fault.name})', () async {
        final visitId = await stack.cancelVisit();

        await killAt('visit', fault, upOnly: true);
        await stack.sync.sync();

        await expectCancelledOnServer(visitId);
        expect(await stack.outboxSize(), 0);
        await expectExactlyOnServer([visitId]);
      });
    }
  });

  test('S3-1: a day in airplane mode — 7 visits with photos, one cancelled, one corrected, the '
      'app killed and the phone rebooted mid-visit — arrives whole through a flaky network', () async {
    await awayFromMidnight();
    await stack.dispose();
    var clock = TestMonotonicClock();
    stack = await Stack.create(monotonic: clock);

    // Morning: synced with the network.
    await stack.sync.sync();
    expect(await stack.db.select(stack.db.outlets).get(), hasLength(1));

    void airplaneMode() {
      stack.api.rule = (_) => Break.request;
      stack.storage.rule = (_) => Break.request;
    }

    airplaneMode();
    final finished = <String>[];
    for (var i = 0; i < 3; i++) {
      final (visitId, _) = await stack.finishVisit(startedAgo: _correctedAgo);
      finished.add(visitId);
      await stack.sync.sync(upOnly: true); // «visit finished»
    }
    final cancelled = await stack.cancelVisit();
    await stack.sync.sync(upOnly: true);
    final corrected = finished.first;
    await stack.correct(corrected);
    await stack.sync.sync(upOnly: true);

    // A visit in progress: 10 minutes at the outlet, then the app is killed and the phone
    // reboots; 5 more minutes after the reboot (ADR-0047 p. 3).
    clock.now = const Duration(seconds: 1000);
    final inProgress = await stack.startVisit();
    await stack.takePhoto(inProgress, 'shelf_photo_before');
    clock.now = const Duration(seconds: 1600);
    await stack.visits.saveAnswer(inProgress, 'display_ok', true);
    clock = TestMonotonicClock(const Duration(seconds: 30));
    stack = await stack.restart(monotonic: clock);
    airplaneMode();
    await stack.sync.sync(); // the start of the app
    final draft = await stack.visit(inProgress);
    expect(draft.status, VisitStatus.draft);
    for (final p in await stack.photosOf(inProgress)) {
      expect(File(p.filePath).existsSync(), isTrue);
    }
    clock.now = const Duration(seconds: 330);
    await stack.takePhoto(inProgress, 'shelf_photo_after');
    await stack.visits.complete(inProgress, finishedAt: DateTime.now());
    expect((await stack.visit(inProgress)).durationMs, 930 * 1000);
    await stack.sync.sync(upOnly: true);

    for (var i = 0; i < 2; i++) {
      final (visitId, _) = await stack.finishVisit();
      finished.add(visitId);
      await stack.sync.sync(upOnly: true);
    }
    final all = [...finished, cancelled, inProgress];
    expect(all, hasLength(7));
    for (final id in all) {
      expect((await stack.visit(id)).status, VisitStatus.completed);
    }
    expect(await stack.outboxSize(), greaterThan(7));
    await expectExactlyOnServer(const []);

    // Evening: the network is back with drops, every fifth request, before or after the server. A
    // photo takes three requests in a row and a request without an answer ends the phase
    // (ADR-0021 p. 3): with four good requests between drops every session moves on.
    var n = 0;
    Break? flaky(RequestOptions _) {
      final i = n++;
      if (i % 5 != 4) return null;
      return (i ~/ 5).isEven ? Break.request : Break.answer;
    }

    stack.api.rule = flaky;
    stack.storage.rule = flaky;
    for (var s = 0; s < 60 && await stack.outboxSize() > 0; s++) {
      await stack.sync.sync(manual: true);
    }
    expect(await stack.outboxSize(), 0);

    // The network steadies: the indicator says «synced».
    stack.api.rule = null;
    stack.storage.rule = null;
    await stack.sync.sync();
    final status = await stack.sync.watchStatus().first;
    expect(status.pendingVisits, 0);
    expect(status.pendingPhotos, 0);
    expect(status.rejectedVisits, 0);
    expect(status.rejectedPhotos, 0);
    expect(status.noAccess, isFalse);
    expect(status.lastSuccessAt, isNotNull);

    await expectExactlyOnServer(all);
    final correctedCard = await expectDelivered(corrected, revision: 2);
    expect(correctedCard['photos'], hasLength(3));
    for (final id in finished.skip(1)) {
      final card = await expectDelivered(id);
      expect(card['photos'], hasLength(2));
    }
    await expectCancelledOnServer(cancelled);
    final rebooted = await expectDelivered(inProgress);
    expect(rebooted['photos'], hasLength(2));
    expect(rebooted['duration_seconds'], 930);
  }, timeout: _nearMidnight);
}
