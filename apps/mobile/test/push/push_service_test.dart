import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart' show Locale;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/api/generated/export.dart' show FallbackClient;
import 'package:sfa/auth/session.dart';
import 'package:sfa/chat/chat_presence.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/push/push_data.dart';
import 'package:sfa/push/push_messaging.dart';
import 'package:sfa/push/push_service.dart';

import '../helpers/fake_api.dart';
import '../helpers/push.dart';

/// Push in the app (ADR-0116 p. 9, scenarios P-1, P-2, P-5, P-7 of push.md).
void main() {
  late FakeMessaging messaging;
  late FakePushTokens tokens;
  late FakeNotices notices;
  late ChatPresence presence;
  late PushService push;
  late String locale;
  late int syncs;
  late List<Object> errors;

  const userA = Session(
    user: UserRow(id: 'user-a', name: 'A', email: 'a@example.test'),
    project: ProjectRow(id: pushProject, name: 'Demo Merch'),
  );
  const userB = Session(
    user: UserRow(id: 'user-b', name: 'B', email: 'b@example.test'),
    project: ProjectRow(id: pushProject, name: 'Demo Merch'),
  );

  setUp(() {
    messaging = FakeMessaging();
    tokens = FakePushTokens();
    notices = FakeNotices();
    presence = ChatPresence();
    locale = 'en';
    syncs = 0;
    errors = [];
    push = PushService(
      messaging: messaging,
      tokens: tokens,
      notices: notices,
      presence: presence,
      platform: 'android',
      locale: () => locale,
      sync: () async => syncs++,
      onError: (error, _) => errors.add(error),
    );
  });

  tearDown(() => push.dispose());

  /// Lets the streams deliver.
  Future<void> settle() => pumpEventQueue();

  group('token', () {
    test('goes after sign-in with the platform and the language, once while '
        'nothing changes', () async {
      await push.start();
      expect(tokens.saved, isEmpty, reason: 'nobody signed in');
      await push.signedIn(userA);
      await push.refresh();
      await push.refresh();
      expect(tokens.saved, ['token-1 android en']);
    });

    test(
      'goes again when FCM renews it and when the language changes',
      () async {
        await push.start();
        await push.signedIn(userA);
        messaging.renew('token-2');
        await settle();
        locale = 'ru';
        await push.refresh();
        expect(tokens.saved, [
          'token-1 android en',
          'token-2 android en',
          'token-2 android ru',
        ]);
      },
    );

    test('offline it goes on the next refresh, without an error', () async {
      tokens.offline = true;
      await push.signedIn(userA);
      expect(tokens.saved, isEmpty);
      tokens.offline = false;
      await push.refresh();
      expect(tokens.saved, ['token-1 android en']);
      expect(errors, isEmpty);
    });

    test(
      'no token yet (iOS before APNs): nothing, asked again later',
      () async {
        messaging.currentToken = null;
        await push.signedIn(userA);
        expect(tokens.saved, isEmpty);
        messaging.currentToken = 'token-1';
        await push.refresh();
        expect(tokens.saved, ['token-1 android en']);
      },
    );

    test('every sign-in sends it, another user too (P-5)', () async {
      await push.signedIn(userA);
      await push.signingOut();
      await push.signedOut();
      await push.signedIn(userB);
      expect(tokens.saved, ['token-1 android en', 'token-1 android en']);
    });

    test('sign-out deletes it on the server and at FCM; offline it signs out '
        'all the same', () async {
      await push.signedIn(userA);
      await push.signingOut();
      expect(tokens.removed, 1);
      expect(messaging.deleted, 1);

      tokens.offline = true;
      await push.signingOut();
      expect(tokens.removed, 1);
      expect(errors, isEmpty);
    });

    test('while signing out nothing is sent; a token being sent goes before '
        'the deletion (P-5)', () async {
      final gated = _GatedTokens();
      final leaving = PushService(
        messaging: messaging,
        tokens: gated,
        notices: notices,
        presence: presence,
        platform: 'android',
        locale: () => locale,
        sync: () async {},
      );
      final sending = leaving.signedIn(userA);
      await settle();
      final out = leaving.signingOut();
      await settle();
      expect(gated.log, ['save'], reason: 'the deletion waits for it');
      gated.release.complete();
      await sending;
      await out;
      expect(gated.log, ['save', 'remove']);

      // Back in the app or a language change before the sign-out ends.
      locale = 'ru';
      await leaving.refresh();
      expect(gated.log, ['save', 'remove']);
      await leaving.dispose();
    });

    test('a slow sign-out waits at most its timeout', () async {
      final slow = PushService(
        messaging: messaging,
        tokens: _HangingTokens(),
        notices: notices,
        presence: presence,
        platform: 'ios',
        locale: () => 'en',
        sync: () async {},
        signOutTimeout: const Duration(milliseconds: 20),
      );
      await slow.signedIn(userA);
      await slow.signingOut();
      await slow.dispose();
    });
  });

  group('foreground', () {
    setUp(() async {
      await push.start();
      await push.signedIn(userA);
    });

    test('a new task is shown on «Tasks» and syncs at once (P-1)', () async {
      messaging.receive(
        taskPush('7a000000-0000-4000-8000-000000000001'),
        title: 'New task',
        body: 'Big Market: new display',
      );
      await settle();
      expect(syncs, 1);
      final notice = notices.shown.single;
      expect(notice.title, 'New task');
      expect(notice.body, 'Big Market: new display');
      expect(notice.channel, 'tasks');
      expect(notice.group, isNull);
      expect(
        jsonDecode(notice.payload),
        taskPush('7a000000-0000-4000-8000-000000000001'),
      );
    });

    test('a message is shown on «Messages», grouped by its chat; one id per '
        'chat (P-2)', () async {
      const chat = 'c1000000-0000-4000-8000-000000000001';
      messaging.receive(chatPush(chat), title: 'Anna', body: 'one');
      messaging.receive(chatPush(chat), title: 'Anna', body: 'two');
      messaging.receive(
        chatPush(chat, type: 'chat.announcement'),
        title: 'Announcements',
        body: 'news',
      );
      await settle();
      expect(syncs, 0);
      expect(notices.shown.map((n) => n.channel), [
        'messages',
        'messages',
        'announcements',
      ]);
      expect(notices.shown.map((n) => n.group).toSet(), {chat});
      expect(notices.shown[0].id, notices.shown[1].id);
    });

    test(
      'the chat open on the screen is not shown, another one is (P-2)',
      () async {
        const open = 'c1000000-0000-4000-8000-000000000001';
        const other = 'c1000000-0000-4000-8000-000000000002';
        presence.opened(open);
        messaging.receive(chatPush(open), title: 'Anna', body: 'here');
        messaging.receive(chatPush(other), title: 'Irina', body: 'there');
        await settle();
        expect(notices.shown.map((n) => n.body), ['there']);

        presence.closed(open);
        messaging.receive(chatPush(open), title: 'Anna', body: 'again');
        await settle();
        expect(notices.shown.map((n) => n.body), ['there', 'again']);
      },
    );

    test('a silent sync only syncs (P-7)', () async {
      messaging.receive(syncPush());
      await settle();
      expect(syncs, 1);
      expect(notices.shown, isEmpty);
    });

    test('an unknown type or broken data is skipped', () async {
      messaging.receive({
        'type': 'visit.rejected',
        'project_id': pushProject,
      }, title: 'x');
      messaging.receive({'type': 'chat.message', 'project_id': pushProject});
      await settle();
      expect(syncs, 0);
      expect(notices.shown, isEmpty);
      expect(errors, isEmpty);
    });

    test('ADR-0145 p. 11: a push of the host app (no OctoSFA type) is not '
        'shown and syncs nothing', () async {
      messaging.receive(
        {'notification_id': '42', 'screen': 'news'},
        title: 'Legacy',
        body: 'x',
      );
      await settle();
      expect(syncs, 0);
      expect(notices.shown, isEmpty);
      expect(errors, isEmpty);
    });

    test(
      'signed out: nothing is shown or synced, the shown ones go (P-5)',
      () async {
        await push.signedOut();
        expect(notices.cleared, 1);
        messaging.receive(taskPush('t1'), title: 'New task', body: 'x');
        await settle();
        expect(syncs, 0);
        expect(notices.shown, isEmpty);
      },
    );
  });

  group('taps', () {
    test('a tap of the system opens the task or the chat; a silent push '
        'opens nothing', () async {
      await push.start();
      await push.signedIn(userA);
      final targets = <PushTarget>[];
      final sub = push.targets.listen(targets.add);
      messaging.tap(taskPush('t1'));
      await settle();
      expect(push.takePending(), isA<OpenTask>());
      expect(push.takePending(), isNull, reason: 'taken once');
      messaging.tap(chatPush('c1'));
      messaging.tap(syncPush());
      await settle();
      expect(targets.map((t) => t.runtimeType), [OpenTask, OpenChat]);
      final chat = push.takePending()! as OpenChat;
      expect(chat.chatId, 'c1');
      expect(chat.projectId, pushProject);
      await sub.cancel();
    });

    test('ADR-0145 p. 11: a tap on a push of the host app opens nothing (the '
        'day, as an unknown one)', () async {
      await push.start();
      await push.signedIn(userA);
      final targets = <PushTarget>[];
      final sub = push.targets.listen(targets.add);
      messaging.tap({'notification_id': '42', 'screen': 'news'});
      await settle();
      expect(targets, isEmpty);
      expect(push.takePending(), isNull);
      await sub.cancel();
    });

    test('a tap on a notification the app showed opens it too', () async {
      await push.start();
      await push.signedIn(userA);
      notices.tap(jsonEncode(chatPush('c2')));
      notices.tap('not json');
      await settle();
      expect((push.takePending()! as OpenChat).chatId, 'c2');
    });

    test('the tap that started the app waits for the session', () async {
      messaging.initial = PushMessage(taskPush('t7'));
      await push.start();
      await push.signedIn(userA);
      expect((push.takePending()! as OpenTask).taskId, 't7');
    });

    test('so does the app\'s own notification that started it; signed out '
        'it is dropped', () async {
      notices.launch = jsonEncode(chatPush('c3'));
      await push.start();
      await push.signedOut();
      expect(push.takePending(), isNull);
    });

    test('signed out: a tap opens nothing (P-5)', () async {
      await push.start();
      await push.signedIn(userA);
      await push.signedOut();
      messaging.tap(taskPush('t1'));
      await settle();
      expect(push.takePending(), isNull);
    });
  });

  test('the token over the mobile API: PUT with platform and language, '
      'DELETE', () async {
    const path = '/api/mobile/v1/me/push-token';
    final api = FakeApi()..routes[path] = (_, _) => const FakeReply(204);
    final dio = Dio(BaseOptions(baseUrl: 'http://api.test'))
      ..httpClientAdapter = api;
    final tokens = ApiPushTokens(FallbackClient(dio));
    await tokens.save('token-1', 'ios', 'ru');
    await tokens.remove();
    expect(api.requests.map((r) => '${r.method} ${r.path}'), [
      'PUT $path',
      'DELETE $path',
    ]);
    expect(api.bodies.first, {
      'token': 'token-1',
      'platform': 'ios',
      'locale': 'ru',
    });
  });

  test('the channels have names in the app\'s language', () async {
    final en = pushChannelNames(lookupAppLocalizations(const Locale('en')));
    final ru = pushChannelNames(lookupAppLocalizations(const Locale('ru')));
    expect(en.keys, ['tasks', 'messages', 'announcements']);
    expect(en['tasks']!.name, 'Tasks');
    expect(ru['announcements']!.name, 'Объявления');
    await push.createChannels(en);
    expect(notices.channels, en);
  });
}

class _HangingTokens implements PushTokens {
  @override
  Future<void> save(String token, String platform, String locale) async {}

  @override
  Future<void> remove() => Future<void>.delayed(const Duration(days: 1));
}

/// Holds the token's PUT until [release]; logs the requests in order.
class _GatedTokens implements PushTokens {
  final log = <String>[];
  final release = Completer<void>();

  @override
  Future<void> save(String token, String platform, String locale) async {
    log.add('save');
    await release.future;
  }

  @override
  Future<void> remove() async => log.add('remove');
}
