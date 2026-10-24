import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/push/push_settings.dart';
import 'package:sfa/sync/sync_status.dart';

import '../helpers/fake_api.dart';

const settingsPath = '/api/mobile/v1/me/push-settings';
const otherUser = '99999999-9999-4999-8999-999999999999';

/// The notification switches (ADR-0119): shown from the phone, kept on the server, a change made
/// offline goes when the network is back.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeApi api;
  late PushSettingsStore store;
  late List<Object> errors;
  var server = <String, Object?>{'tasks': true, 'chat_messages': true};

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_push_settings_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c9' * 32);
    api = FakeApi();
    server = {'tasks': true, 'chat_messages': true};
    api.routes[settingsPath] = (request, body) {
      if (request.method == 'PUT') server = {...server, ...body};
      return FakeReply(200, server);
    };
    final dio = Dio(BaseOptions(baseUrl: 'http://api.test'))
      ..httpClientAdapter = api;
    errors = [];
    store = PushSettingsStore(db, dio, onError: (e, _) => errors.add(e));
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<PushPrefs> current([String user = userId]) => store.watch(user).first;

  List<Map<String, Object?>> puts() => [
    for (var i = 0; i < api.requests.length; i++)
      if (api.requests[i].method == 'PUT') api.bodies[i],
  ];

  test('both switches are on before the server answered', () async {
    expect(await current(), const PushPrefs());
    expect(api.requests, isEmpty);
  });

  test('refresh shows what the server keeps', () async {
    server = {'tasks': false, 'chat_messages': true};
    await store.refresh(userId);
    expect(await current(), const PushPrefs(tasks: false));
  });

  test('a change goes to the server with both switches', () async {
    await store.change(userId, chatMessages: false);
    expect(await current(), const PushPrefs(chatMessages: false));
    expect(puts(), [
      {'tasks': true, 'chat_messages': false},
    ]);
    expect(server['chat_messages'], false);
  });

  test(
    'offline: the change shows at once and goes after the network is back',
    () async {
      api.routes[settingsPath] = (_, _) => const FakeReply.offline();
      await store.change(userId, tasks: false);
      expect(await current(), const PushPrefs(tasks: false));
      // A refresh offline never brings the old value back.
      await store.refresh(userId);
      expect(await current(), const PushPrefs(tasks: false));

      api.routes[settingsPath] = (request, body) {
        if (request.method == 'PUT') server = {...server, ...body};
        return FakeReply(200, server);
      };
      await store.flush(userId);
      expect(server['tasks'], false);
      final sent = puts().length;
      // Sent: the next flush has nothing to do.
      await store.flush(userId);
      expect(puts(), hasLength(sent));
      expect(errors, isEmpty);
    },
  );

  test(
    'a waiting change is sent by refresh instead of reading the server',
    () async {
      api.routes[settingsPath] = (_, _) => const FakeReply.offline();
      await store.change(userId, tasks: false);
      api.routes[settingsPath] = (request, body) {
        if (request.method == 'PUT') server = {...server, ...body};
        return FakeReply(200, server);
      };
      await store.refresh(userId);
      expect(server['tasks'], false);
      expect(api.requests.where((r) => r.method == 'GET'), isEmpty);
    },
  );

  test(
    'a change made while a request is out is not overwritten by its answer',
    () async {
      final answer = Completer<void>();
      api.routes[settingsPath] = (request, body) async {
        if (request.method == 'PUT') {
          server = {...server, ...body};
          if (body['tasks'] == false) await answer.future;
        }
        return FakeReply(200, server);
      };
      final first = store.change(userId, tasks: false);
      await pumpEventQueue();
      final second = store.change(userId, chatMessages: false);
      await pumpEventQueue();
      answer.complete();
      await Future.wait([first, second]);
      expect(
        await current(),
        const PushPrefs(tasks: false, chatMessages: false),
      );
      expect(server, {'tasks': false, 'chat_messages': false});
    },
  );

  test('a refresh answer does not overwrite a change made meanwhile', () async {
    final answer = Completer<void>();
    api.routes[settingsPath] = (request, body) async {
      if (request.method == 'GET') await answer.future;
      if (request.method == 'PUT') server = {...server, ...body};
      return FakeReply(200, {'tasks': true, 'chat_messages': true, ...body});
    };
    final refresh = store.refresh(userId);
    await pumpEventQueue();
    // The change waits behind the refresh; the phone shows it at once.
    final change = store.change(userId, tasks: false);
    await pumpEventQueue();
    expect(await current(), const PushPrefs(tasks: false));
    answer.complete();
    await Future.wait([refresh, change]);
    expect(await current(), const PushPrefs(tasks: false));
    expect(server['tasks'], false);
  });

  test(
    'another user does not see nor send the copy of the previous one',
    () async {
      api.routes[settingsPath] = (_, _) => const FakeReply.offline();
      await store.change(userId, tasks: false);
      expect(await current(otherUser), const PushPrefs());
      api.routes[settingsPath] = (_, _) =>
          const FakeReply(200, {'tasks': true, 'chat_messages': true});
      await store.flush(otherUser);
      expect(
        puts(),
        hasLength(1),
      ); // only the offline attempt of the first user
    },
  );

  test('a revoked device or a signed-out session is quiet; other errors are reported', () async {
    api.routes[settingsPath] = (_, _) => FakeReply(403, error(403, 'revoked'));
    await store.change(userId, tasks: false);
    expect(errors, isEmpty);
    expect(await current(), const PushPrefs(tasks: false));

    api.routes[settingsPath] = (_, _) => FakeReply(400, error(400, 'bad'));
    await store.flush(userId);
    expect(errors, hasLength(1));
    // Refused for good: not sent again after every session, reported once.
    final sent = puts().length;
    await store.flush(userId);
    expect(puts(), hasLength(sent));
    expect(errors, hasLength(1));
    // A refused read changes nothing either.
    await store.refresh(userId);
    expect(await current(), const PushPrefs(tasks: false));
    expect(errors, hasLength(2));
  });

  test(
    'a server error is reported and retried after the next session',
    () async {
      api.routes[settingsPath] = (_, _) => FakeReply(503, error(503, 'down'));
      await store.change(userId, tasks: false);
      expect(errors, hasLength(1));
      api.routes[settingsPath] = (request, body) {
        if (request.method == 'PUT') server = {...server, ...body};
        return FakeReply(200, server);
      };
      await store.flush(userId);
      expect(server['tasks'], false);
    },
  );

  test('two switches tapped at once both stay', () async {
    api.routes[settingsPath] = (_, _) => const FakeReply.offline();
    await Future.wait([
      store.change(userId, tasks: false),
      store.change(userId, chatMessages: false),
    ]);
    expect(await current(), const PushPrefs(tasks: false, chatMessages: false));
  });

  test('an unreadable copy counts as the defaults', () async {
    await db
        .into(db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.pushSettings,
            value: const Value('{not json'),
          ),
        );
    expect(await current(), const PushPrefs());
  });

  test('every successful sync session flushes a waiting change', () async {
    api.routes[settingsPath] = (_, _) => const FakeReply.offline();
    await store.change(userId, tasks: false);
    api.routes[settingsPath] = (request, body) {
      if (request.method == 'PUT') server = {...server, ...body};
      return FakeReply(200, server);
    };
    final status = StreamController<SyncStatus>();
    final subscription = store.flushAfterSync(status.stream, userId);
    status.add(const SyncStatus()); // no session yet: nothing
    await pumpEventQueue();
    expect(server['tasks'], true);
    status.add(SyncStatus(lastSuccessAt: DateTime.utc(2026, 10, 24, 12)));
    await pumpEventQueue();
    expect(server['tasks'], false);
    await subscription.cancel();
    await status.close();
  });
}
