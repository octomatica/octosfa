import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/reminders/end_of_day_reminder.dart';

import '../helpers/l10n.dart';

/// Keeps what the reminder asked of the OS.
class FakeNotifications implements Notifications {
  final scheduled = <int, (DateTime, String, String)>{};
  String? channel;
  int permissionRequests = 0;
  bool granted = true;
  Object? fails;

  @override
  Future<void> schedule(
    int id,
    DateTime at,
    String title,
    String body, {
    required String channel,
    required String channelDescription,
  }) async {
    if (fails != null) throw fails!;
    scheduled[id] = (at, title, body);
    this.channel = channel;
  }

  @override
  Future<void> cancel(int id) async => scheduled.remove(id);

  @override
  Future<bool> requestPermission() async {
    permissionRequests++;
    return granted;
  }

  @override
  Future<bool> enabled() async => granted;
}

void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeNotifications notifications;
  late List<Object> errors;
  late EndOfDayReminder reminder;
  var now = DateTime(2026, 10, 20, 12);
  const user = UserRow(id: 'u1', name: 'Field Worker', email: 'f@example.test');
  const project = ProjectRow(id: 'p1', name: 'Demo Merch');

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_reminder_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'd7' * 32);
    await db.saveSession(user, project);
    notifications = FakeNotifications();
    errors = [];
    now = DateTime(2026, 10, 20, 12);
    reminder = EndOfDayReminder(
      db,
      notifications,
      clock: () => now,
      onError: (e, _) => errors.add(e),
    );
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> finishVisit(String id, {String userId = 'u1'}) async {
    final store = VisitStore(db);
    await store.createDraft(
      id: id,
      userId: userId,
      projectId: project.id,
      outletId: 'o1',
      configVersion: 1,
      templateKey: 't',
      startedAt: now,
    );
    await store.complete(id, finishedAt: now);
  }

  test(
    'S3-11: visits in the outbox: today at 19:00, with their number',
    () async {
      for (final id in ['v1', 'v2', 'v3', 'v4']) {
        await finishVisit(id);
      }

      await reminder.update();

      expect(notifications.scheduled, {
        EndOfDayReminder.notificationId: (
          DateTime(2026, 10, 20, 19),
          'Visits not uploaded',
          'Not uploaded: 4 visits. Connect to the network.',
        ),
      });
    },
  );

  test(
    'in the app\'s language at the moment of scheduling (ADR-0094 p. 9)',
    () async {
      var l10n = ru;
      reminder = EndOfDayReminder(
        db,
        notifications,
        clock: () => now,
        strings: () => l10n,
      );
      for (final id in ['v1', 'v2']) {
        await finishVisit(id);
      }

      await reminder.update();
      expect(
        notifications.scheduled[EndOfDayReminder.notificationId]!.$2,
        'Визиты не отправлены',
      );
      expect(
        notifications.scheduled[EndOfDayReminder.notificationId]!.$3,
        'Не отправлено 2 визита. Подключитесь к сети.',
      );
      expect(notifications.channel, 'Напоминания об отправке');

      l10n = en;
      await reminder.update();
      expect(
        notifications.scheduled[EndOfDayReminder.notificationId]!.$3,
        'Not uploaded: 2 visits. Connect to the network.',
      );
      expect(notifications.channel, 'Upload reminders');
    },
  );

  test('the time of the project settings, tomorrow once it passed', () async {
    await finishVisit('v1');
    await db
        .into(db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.settings,
            value: Value(jsonEncode({'sync_reminder_time': '11:30'})),
          ),
        );

    await reminder.update();

    final (at, _, body) =
        notifications.scheduled[EndOfDayReminder.notificationId]!;
    expect(at, DateTime(2026, 10, 21, 11, 30));
    expect(body, 'Not uploaded: 1 visit. Connect to the network.');
  });

  test('nothing waits: the reminder is cancelled', () async {
    await finishVisit('v1');
    await reminder.update();
    await db.delete(db.outbox).go();

    await reminder.update();

    expect(notifications.scheduled, isEmpty);
  });

  test('visits of another user who signed in earlier do not count', () async {
    await finishVisit('v1', userId: 'someone-else');

    await reminder.update();

    expect(notifications.scheduled, isEmpty);
  });

  test('a failing plugin is reported, not thrown', () async {
    await finishVisit('v1');
    notifications.fails = StateError('no plugin');

    await reminder.update();

    expect(errors.single, isA<StateError>());
  });

  test(
    'Г9: asked once; a refusal of the explanation does not ask the OS',
    () async {
      expect(await reminder.shouldAsk(), isTrue);

      await reminder.ask(request: false);

      expect(await reminder.shouldAsk(), isFalse);
      expect(notifications.permissionRequests, 0);
    },
  );

  test('Г9: agreeing asks the OS and schedules what waits', () async {
    await finishVisit('v1');

    await reminder.ask(request: true);

    expect(notifications.permissionRequests, 1);
    expect(notifications.scheduled, hasLength(1));
    expect(await reminder.shouldAsk(), isFalse);
  });
}
