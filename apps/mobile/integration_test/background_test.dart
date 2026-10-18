// Integration test of task 1.10 on an Android emulator against the API and MinIO in containers
// (integration_test/stack.sh): the upload task of the OS (WorkManager) delivers a visit and its
// photos, with the app closed and with the app in the background (ADR-0022, S1-9).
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
      lock: SessionLock(const IsolatePortRegistry()),
      onSyncError: (error, stack) => fail('sync error: $error\n$stack'),
    );
    await deps!.auth.login(fieldWorker, password);
  });

  tearDown(() async {
    await deps?.dispose();
    deps = null;
  });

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

  test(
    'S1-9: with the app closed, WorkManager delivers the visit and its photos',
    () async {
      final visitId = await finishVisit(deps!.database);
      // The app is gone: no port of its isolate, no database open.
      await deps!.dispose();
      deps = null;

      await const OsBackgroundTasks().scheduleUpload();

      final key = (await SecureStore().readDatabaseKey())!;
      await delivered(visitId, <T>(query) async {
        final db = await AppDatabase.open(File('${data.path}/sfa.db'), key);
        try {
          return await query(db);
        } finally {
          await db.close();
        }
      });
    },
    timeout: const Timeout(Duration(minutes: 5)),
  );

  test('S1-9: with the app in the background, the task has the app send the outbox', () async {
    final app = deps!;
    // Upload sessions of the app: after the pause only the task asks for one, through the port.
    var appUploads = 0;
    final scheduler = SyncScheduler(
      ({upOnly = false, manual = false}) {
        if (upOnly) appUploads++;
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
    final visitId = await finishVisit(app.database);

    scheduler.didChangeAppLifecycleState(AppLifecycleState.paused);

    await delivered(visitId, <T>(query) => query(app.database));
    expect(appUploads, greaterThan(0), reason: 'the app sent, not the task');
    scheduler.stop();
  }, timeout: const Timeout(Duration(minutes: 5)));
}
