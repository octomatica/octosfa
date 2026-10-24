// Integration test of task M.10 on a device or emulator against the API in containers
// (integration_test/stack.sh): the messenger turned on in the project reaches the phone with the
// pull, the field worker opens a direct chat with the project admin, a message of the office comes
// over the WebSocket, and the phone's message gets through a lost answer exactly once and is read
// (ADR-0109). The whole C-1, C-4 and C-5 of docs/scenarios/messenger.md are M.12.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/chat_test.dart --dart-define-from-file=integration_test/stack.json

import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/api/generated/export.dart';
import 'package:sfa/chat/chat_realtime.dart';
import 'package:sfa/chat/messenger.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/features/chat/chat_bloc.dart';

import 'sync_stack.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Stack stack;
  late Server server;
  late String project;
  Messenger? messenger;

  setUp(() async {
    stack = await Stack.create();
    server = await Server.signIn();
    project = await stack.projectId;
  });

  tearDown(() async {
    await messenger?.dispose();
    messenger = null;
    // The other tests of the stand run with the messenger as it was set up: off.
    await server.setMessenger(project, false);
    server.close();
    await stack.dispose();
  });

  /// Waits up to [seconds] for [bloc] to reach a state [test] accepts.
  Future<ChatState> until(
    ChatBloc bloc,
    bool Function(ChatState state) test, {
    int seconds = 20,
  }) => test(bloc.state)
      ? Future.value(bloc.state)
      : bloc.stream.firstWhere(test).timeout(Duration(seconds: seconds));

  test('a message of the office comes live, the phone\'s goes once through '
      'a lost answer and is read', () async {
    await server.setMessenger(project, true);
    await stack.sync.sync();
    expect(await FieldData(stack.db).watchMessengerEnabled().first, isTrue);

    final user = await stack.userId;
    final m = messenger = Messenger(
      api: FallbackClient(stack.apiDio),
      projectId: project,
      userId: user,
      retryEvery: const Duration(seconds: 1),
      realtime: ChatRealtime(
        uri: realtimeUri(apiBaseUrl),
        projectId: project,
        token: stack.auth.accessToken,
        refreshToken: stack.auth.refresh,
      ),
    );
    final ready = m.readies.first.timeout(const Duration(seconds: 20));
    m.resume();
    await ready;

    // «Announcements» is there for everyone of the project (ADR-0102 p. 4).
    await m.refreshChats();
    expect(m.chats!.chats.map((c) => c.kind), contains(ChatKind.announcements));

    // «New chat» with the office.
    final office = (await m.contacts()).firstWhere(
      (c) => c.role == ChatRole.projectAdmin,
    );
    final chat = await m.openDirect(office.id);
    final bloc = ChatBloc(m, chat.id)..add(const ChatOpened());
    addTearDown(bloc.close);
    await until(bloc, (s) => s.details != null);

    // The office writes: the event brings it over REST.
    await server.sendMessage(project, chat.id, 'Hello from the office');
    final got = await until(
      bloc,
      (s) => s.messages.any((x) => x.text == 'Hello from the office'),
    );
    expect(got.messages.last.author.id, office.id);

    // The answer to the phone's message is lost: the same id goes again, one message.
    var lost = false;
    stack.api.rule = (r) {
      if (!lost && r.method == 'PUT' && r.uri.path.contains('/messages/')) {
        lost = true;
        return Break.answer;
      }
      return null;
    };
    bloc.add(const ChatSendRequested('Hi office'));
    final sent = await until(
      bloc,
      (s) => s.pending.isEmpty && s.messages.any((x) => x.text == 'Hi office'),
    );
    expect(lost, isTrue);
    final mine = sent.messages.lastWhere((x) => x.text == 'Hi office');
    expect(sent.statusOf(mine, user).status, OwnStatus.delivered);
    expect(
      (await server.messageTexts(
        project,
        chat.id,
      )).where((t) => t == 'Hi office'),
      hasLength(1),
    );

    // The office read it: two ticks on the phone, by the event.
    await server.readChat(project, chat.id, mine.seq);
    await until(bloc, (s) => s.statusOf(mine, user).status == OwnStatus.read);
  });
}
