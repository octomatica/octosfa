import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/chat/messenger.dart';
import 'package:sfa/features/chat/chat_bloc.dart';

import '../helpers/chat.dart';
import '../helpers/fake_api.dart' show projectId;

/// The state of one chat: what comes while it is loading is read after it (ADR-0109 p. 4).
void main() {
  late FakeChatServer server;
  late FakeSockets sockets;
  late Messenger messenger;

  Future<void> settle() async {
    for (var i = 0; i < 20; i++) {
      await Future<void>.delayed(Duration.zero);
    }
  }

  setUp(() async {
    server = FakeChatServer()..seed();
    sockets = FakeSockets();
    messenger = fakeMessenger(server, sockets);
    messenger.resume();
    await settle();
  });

  tearDown(() => messenger.dispose());

  test('an event and a new connection while the chat loads: one catch-up '
      'after the last message, not the whole history', () async {
    server.write(teamChat, supervisorId, 'one');
    server.holdHistory = Completer<void>();
    final bloc = ChatBloc(messenger, teamChat)..add(const ChatOpened());
    addTearDown(bloc.close);
    await settle();
    expect(bloc.state.loading, isTrue);

    // Written after the first page was read, its event comes before the page does.
    server.write(teamChat, supervisorId, 'two');
    sockets
      ..ready()
      ..current.push({
        'type': 'message.created',
        'chat_id': teamChat,
        'message_id': 'x',
        'seq': 2,
        'author_id': supervisorId,
      });
    await settle();
    server.holdHistory!.complete();
    await settle();

    expect(bloc.state.loading, isFalse);
    expect(bloc.state.messages.map((m) => m.text), ['one', 'two']);
    expect(server.afters, [1]);
    expect(
      server.requests.where(
        (r) => r == 'GET /api/mobile/v1/projects/$projectId/chats/$teamChat',
      ),
      hasLength(2),
    );
  });
}
