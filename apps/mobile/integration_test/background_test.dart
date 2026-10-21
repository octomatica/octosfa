// Integration test of tasks 1.10 and 3.13 on an Android emulator against the API and MinIO in
// containers (integration_test/stack.sh): the tasks of the OS (WorkManager) run a full session,
// pull included, with the app closed and with the app in the background (ADR-0022, ADR-0046;
// S1-9, S3-B1).
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/background_test.dart --dart-define-from-file=integration_test/stack.json
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:sfa/app/dependencies.dart';
import 'package:sfa/background/os_background_tasks.dart';
import 'package:sfa/config/app_config.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/security/secure_store.dart';
import 'package:sfa/sync/process_ports.dart';
import 'package:sfa/sync/sync_scheduler.dart';
import 'package:uuid/uuid.dart';

const fieldWorker = String.fromEnvironment('E2E_FIELD_EMAIL');
const password = String.fromEnvironment('E2E_PASSWORD');
const outletId = String.fromEnvironment('E2E_OUTLET_ID');

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Directory data;
  AppDependencies? deps;

  /// The session lock of the app's sync: the test changes sync state only while no session runs.
  late SessionLock lock;

  setUp(() async {
    expect(
      [fieldWorker, password, outletId],
      everyElement(isNotEmpty),
      reason: 'run with --dart-define-from-file=integration_test/stack.json',
    );
    // A fresh install with the real Keychain/Keystore: the background engine reads them too.
    await const FlutterSecureStorage().deleteAll();
    data = await getApplicationSupportDirectory();
    for (final e in data.listSync()) {
      if (e.path.contains('sfa.db') || e.path.endsWith('/photos')) {
        e.deleteSync(recursive: true);
      }
    }
    await OsBackgroundTasks.initialize();
    deps = await AppDependencies.create(
      AppConfig.fromEnvironment(),
      lock: lock = SessionLock(const IsolatePortRegistry()),
      onSyncError: (error, stack) => fail('sync error: $error\n$stack'),
    );
    await deps!.auth.login(fieldWorker, password);
  });

  tearDown(() async {
    await const OsBackgroundTasks().cancelPeriodicSync();
    await deps?.dispose();
    deps = null;
  });

  /// Reads the database with a connection of its own: the app is closed.
  Future<T> readClosed<T>(Future<T> Function(AppDatabase db) query) async {
    final key = (await SecureStore().readDatabaseKey())!;
    final db = await AppDatabase.open(File('${data.path}/sfa.db'), key);
    try {
      return await query(db);
    } finally {
      await db.close();
    }
  }

  /// Waits until a pull brought the stack's outlet to the phone.
  Future<void> pulled(
    Future<T> Function<T>(Future<T> Function(AppDatabase db)) read,
  ) async {
    final deadline = DateTime.now().add(const Duration(minutes: 3));
    while (!await read(
      (db) async => (await (db.select(
        db.outlets,
      )..where((o) => o.id.equals(outletId))).get()).isNotEmpty,
    )) {
      if (DateTime.now().isAfter(deadline)) fail('the outlet was not pulled');
      await Future<void>.delayed(const Duration(seconds: 1));
    }
  }

  /// A finished, valid visit of slice1_visit with two photos in the outbox.
  Future<String> finishVisit(AppDatabase db) async {
    final visits = VisitStore(db);
    final session = (await db.loadSession())!;
    final visitId = const Uuid().v4();
    final now = DateTime.now();
    await visits.createDraft(
      id: visitId,
      userId: session.$1.id,
      projectId: session.$2.id,
      outletId: outletId,
      configVersion: 1,
      templateKey: 'slice1_visit',
      startedAt: now.subtract(const Duration(minutes: 15)),
      start: const GeoPoint(52.23, 21.01, 10),
    );
    final photos = Directory('${data.path}/photos')..createSync();
    for (final question in ['shelf_photo_before', 'shelf_photo_after']) {
      final id = const Uuid().v4();
      final file = File('${photos.path}/$id.jpg')
        ..writeAsBytesSync(List.generate(30000, (i) => i % 251));
      await visits.addPhoto(
        id: id,
        visitId: visitId,
        questionKey: question,
        filePath: file.path,
        takenAt: now.subtract(const Duration(minutes: 10)),
        source: 'camera',
      );
      await visits.saveAnswer(visitId, question, [id]);
    }
    await visits.saveAnswer(visitId, 'display_ok', true);
    await visits.complete(visitId, finishedAt: now);
    return visitId;
  }

  /// Waits until the visit is accepted and the outbox is empty, reading the database through
  /// [read] (the app's connection, or a new one while the background engine owns the session).
  Future<void> delivered(
    String visitId,
    Future<T> Function<T>(Future<T> Function(AppDatabase db)) read,
  ) async {
    final deadline = DateTime.now().add(const Duration(minutes: 3));
    while (true) {
      final (status, outbox, photos) = await read(
        (db) async => (
          (await (db.select(
            db.visits,
          )..where((v) => v.id.equals(visitId))).getSingle()).status,
          (await db.select(db.outbox).get()).length,
          (await db.select(db.photos).get()).map((p) => p.status).toList(),
        ),
      );
      if (status == VisitStatus.accepted &&
          outbox == 0 &&
          photos.every((s) => s == PhotoStatus.uploaded)) {
        return;
      }
      if (DateTime.now().isAfter(deadline)) {
        fail('not delivered: $status, outbox $outbox, photos $photos');
      }
      await Future<void>.delayed(const Duration(seconds: 1));
    }
  }

  test('S1-9, S3-B1: with the app closed, the upload task pulls and delivers the visit and its photos', () async {
    // Signed in, never synced: the outlets have not reached the phone yet.
    final visitId = await finishVisit(deps!.database);
    // The app is gone: no port of its isolate, no database open.
    await deps!.dispose();
    deps = null;

    await const OsBackgroundTasks().scheduleUpload();

    await delivered(visitId, readClosed);
    await pulled(readClosed);
  }, timeout: const Timeout(Duration(minutes: 5)));

  test(
    'S3-B1: with the app closed and nothing to send, the periodic task pulls',
    () async {
      expect(
        await deps!.database.select(deps!.database.outlets).get(),
        isEmpty,
      );
      await deps!.dispose();
      deps = null;

      // WorkManager runs a new periodic task right away, then every 15 minutes.
      await const OsBackgroundTasks().schedulePeriodicSync();

      await pulled(readClosed);
    },
    timeout: const Timeout(Duration(minutes: 5)),
  );

  test('S1-9, S3-B1: with the app in the background, the task has the app run the session', () async {
    final app = deps!;
    // Sessions of the app after the pause: only a task asks for one, through the port.
    var paused = false;
    final background = <bool>[];
    final scheduler = SyncScheduler(
      ({upOnly = false, manual = false}) {
        if (paused) background.add(upOnly);
        return app.sync.sync(upOnly: upOnly, manual: manual);
      },
      background: BackgroundHooks(
        tasks: const OsBackgroundTasks(),
        settled: app.sync.uploadSettled,
      ),
    );
    scheduler.start();
    // The start sync of the app: nothing to send yet.
    await app.sync.sync();
    // The visit, the outlet new to the phone again and the pause happen in one hold of the session
    // lock. The periodic task the scheduler set up runs at once and has the app run a session; on a
    // busy runner it ran between these steps: a session before the delete sent the visit, so the
    // pause left nothing to send, no task came and nothing pulled the outlet back; one whose pull
    // left with the old cursor wrote that cursor back after the delete. Now every session after
    // the lock finds the visit in the outbox and the outlet gone, and the pause schedules the
    // upload task. The upload scheduling the pause starts takes no lock.
    late final String visitId;
    await lock.run(() async {
      visitId = await finishVisit(app.database);
      await app.database.delete(app.database.outlets).go();
      await (app.database.delete(
        app.database.syncState,
      )..where((s) => s.key.equals(SyncState.cursor('outlets')))).go();
      paused = true;
      scheduler.didChangeAppLifecycleState(AppLifecycleState.paused);
    });

    await delivered(visitId, <T>(query) => query(app.database));
    await pulled(<T>(query) => query(app.database));
    // A session the periodic task asked for while the lock was held may have delivered and pulled
    // first; the upload task still has the app sync.
    final deadline = DateTime.now().add(const Duration(minutes: 3));
    while (background.isEmpty && DateTime.now().isBefore(deadline)) {
      await Future<void>.delayed(const Duration(seconds: 1));
    }
    expect(background, isNotEmpty, reason: 'the app synced, not the task');
    expect(
      background,
      everyElement(isFalse),
      reason: 'a full session, pull too',
    );
    scheduler.stop();
  }, timeout: const Timeout(Duration(minutes: 10)));
}
