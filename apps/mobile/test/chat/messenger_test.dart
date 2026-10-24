import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/chat/messenger.dart';

import '../helpers/chat.dart';

/// The messenger of a user: the chat list from REST, events as a reason to read it again, the
/// queue of unsent messages in memory (ADR-0100 p. 5, ADR-0109 p. 3–5).
void main() {
  late FakeChatServer server;
  late FakeSockets sockets;
  late Messenger messenger;

  Future<void> settle() async {
    for (var i = 0; i < 20; i++) {
      await Future<void>.delayed(Duration.zero);
    }
  }

  setUp(() {
    server = FakeChatServer()..seed();
    sockets = FakeSockets();
    messenger = fakeMessenger(
      server,
      sockets,
      retryEvery: const Duration(milliseconds: 20),
    );
  });

  tearDown(() => messenger.dispose());

  test(
    'resume connects and reads the counter; an event reads the list again',
    () async {
      server.write(teamChat, supervisorId, 'Hello team');
      final unread = <int>[];
      messenger.watchUnread().listen(unread.add);
      messenger.resume();
      await settle();
      expect(unread, [1]);
      expect(sockets.current.sent.single['type'], 'auth');

      sockets.ready();
      server.write(announcementsChat, adminId, 'News');
      sockets.current.push({
        'type': 'message.created',
        'chat_id': announcementsChat,
        'message_id': 'x',
        'seq': 1,
        'author_id': adminId,
      });
      await Future<void>.delayed(const Duration(milliseconds: 400));
      expect(unread.last, 2);
    },
  );

  test('a message goes once; offline it is «Not sent» and goes when the '
      'network is back, by itself', () async {
    messenger.resume();
    await settle();
    sockets.ready();
    await settle();
    final sent = <String>[];
    messenger.sent.listen((m) => sent.add(m.text));

    server.offline = true;
    final message = messenger.send(teamChat, 'Shelf is empty');
    expect(messenger.pending(teamChat).single.failed, isFalse);
    await settle();
    expect(messenger.pending(teamChat).single.failed, isTrue);
    expect(messenger.offline, isTrue);

    // Still no network: the timer tries, the message stays.
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect(messenger.pending(teamChat), hasLength(1));
    expect(server.puts[message.id], isNull);

    server.offline = false;
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect(messenger.pending(teamChat), isEmpty);
    expect(sent, ['Shelf is empty']);
    expect(server.puts[message.id], 1);
    expect(server.chats[teamChat]!.messages.single['id'], message.id);
    expect(messenger.offline, isFalse);
  });

  test(
    'a lost answer sends the same id again: one message on the server',
    () async {
      server.loseNextAnswer = true;
      final message = messenger.send(teamChat, 'Twice?');
      await settle();
      expect(messenger.pending(teamChat).single.failed, isTrue);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(messenger.pending(teamChat), isEmpty);
      expect(server.puts[message.id], 2);
      expect(server.chats[teamChat]!.messages, hasLength(1));
    },
  );

  test(
    'a refused message waits for «Retry»; the rest of the queue goes on',
    () async {
      server.reject = true;
      final first = messenger.send(teamChat, 'one');
      await settle();
      expect(messenger.pending(teamChat).single.rejected, isTrue);
      await Future<void>.delayed(const Duration(milliseconds: 50));
      // No automatic repeat of a refusal.
      expect(server.puts[first.id], 1);

      server.reject = false;
      messenger.send(teamChat, 'two');
      await settle();
      expect(messenger.pending(teamChat).single.id, first.id);
      messenger.retry(teamChat, first.id);
      await settle();
      expect(messenger.pending(teamChat), isEmpty);
      expect(server.chats[teamChat]!.messages.map((m) => m['text']), [
        'two',
        'one',
      ]);
    },
  );

  test('offline every message of the queue is «Not sent»; all go in order, '
      'once each', () async {
    server.offline = true;
    final sent = [
      for (final text in ['one', 'two', 'three'])
        messenger.send(teamChat, text),
    ];
    await settle();
    expect(messenger.pending(teamChat).map((m) => m.failed), [
      true,
      true,
      true,
    ]);

    server.offline = false;
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect(messenger.pending(teamChat), isEmpty);
    expect(server.chats[teamChat]!.messages.map((m) => m['text']), [
      'one',
      'two',
      'three',
    ]);
    for (final m in sent) {
      expect(server.puts[m.id], 1);
    }
  });

  for (final (name, status) in [
    ('503 during a deploy', 503),
    ('500', 500),
    ('429', 429),
    ('an answer broken off', -1),
  ]) {
    test(
      '$name: the message waits and goes by itself, no «No connection»',
      () async {
        server.failing = status;
        final message = messenger.send(teamChat, 'Later');
        await settle();
        final waiting = messenger.pending(teamChat).single;
        expect(waiting.failed, isTrue);
        expect(waiting.rejected, isFalse);
        expect(messenger.offline, isFalse);

        server.failing = null;
        await Future<void>.delayed(const Duration(milliseconds: 50));
        expect(messenger.pending(teamChat), isEmpty);
        expect(server.chats[teamChat]!.messages.single['id'], message.id);
      },
    );
  }

  test('after dispose a message is not queued', () async {
    await messenger.dispose();
    messenger.send(teamChat, 'Too late');
    messenger.retry(teamChat, 'x');
    expect(messenger.pending(teamChat), isEmpty);
    expect(server.puts, isEmpty);
  });

  test('a new connection sends what is waiting', () async {
    messenger.resume();
    await settle();
    server.offline = true;
    final m = messenger.send(directChat, 'later');
    await settle();
    server.offline = false;
    sockets.ready();
    await settle();
    expect(messenger.pending(directChat), isEmpty);
    expect(server.puts[m.id], 1);
  });

  test('reading a chat drops the counter at once', () async {
    server.write(teamChat, supervisorId, 'a');
    server.write(teamChat, colleagueId, 'b');
    await messenger.refreshChats();
    expect(messenger.chats!.unreadTotal, 2);
    await messenger.markRead(teamChat, 2);
    expect(messenger.chats!.unreadTotal, 0);
  });

  test('failures: offline, turned off, someone else\'s chat', () async {
    server.offline = true;
    await expectLater(
      messenger.chat(teamChat),
      throwsA(
        isA<ChatException>().having(
          (e) => e.failure,
          'failure',
          ChatFailure.offline,
        ),
      ),
    );
    server.offline = false;
    await expectLater(
      messenger.chat('aaaaaaaa-0000-4000-8000-00000000ffff'),
      throwsA(
        isA<ChatException>().having(
          (e) => e.failure,
          'failure',
          ChatFailure.notFound,
        ),
      ),
    );
    server.disabled = true;
    final errors = <Object>[];
    messenger.watchChats().listen((_) {}, onError: errors.add);
    await messenger.refreshChats();
    await settle();
    expect(chatFailureOf(errors.single), ChatFailure.disabled);
  });

  test('pause closes the connection', () async {
    messenger.resume();
    await settle();
    sockets.ready();
    await settle();
    await messenger.pause();
    expect(sockets.current.closed, isTrue);
  });
}
