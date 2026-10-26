// Integration test of task M.10 on a device or emulator against the API in containers
// (integration_test/stack.sh): the messenger turned on in the project reaches the phone with the
// pull, the field worker opens a direct chat with the project admin, a message of the office comes
// over the WebSocket, and the phone's message gets through a lost answer exactly once and is read
// (ADR-0109). Task M.11 (ADR-0114): a photo and a PDF of the phone go through the storage with
// the message, a file and a task card of the office come and the card names the task the pull
// brought. Task M.12: C-4 — without a network the text and the photo wait as «Not sent» and go
// once each when it is back, the visits of the outbox go as usual; C-5 — the phone is away while
// the office writes three messages, then catches up in order, without doubles, the counter right.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/chat_test.dart --dart-define-from-file=integration_test/stack.json

import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart' show RequestOptions;
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:integration_test/integration_test.dart';
import 'package:sfa/api/generated/export.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/chat/chat_attachments.dart';
import 'package:sfa/chat/chat_realtime.dart';
import 'package:sfa/chat/messenger.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/visits.dart';
import 'package:sfa/features/chat/chat_bloc.dart';
import 'package:sfa/features/chat/chat_cards.dart';
import 'package:sfa/features/visit/visit_context.dart' show localDate;
import 'package:sfa/location/geolocation.dart';
import 'package:sfa/photos/camera.dart';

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

  /// Waits up to [seconds] for [bloc] to reach a state [test] accepts; on timeout, fails with what
  /// is still pending and the last requests of the storage.
  Future<ChatState> until(
    ChatBloc bloc,
    bool Function(ChatState state) test, {
    int seconds = 20,
  }) async {
    if (test(bloc.state)) return bloc.state;
    try {
      return await bloc.stream
          .firstWhere(test)
          .timeout(Duration(seconds: seconds));
    } on TimeoutException {
      final s = bloc.state;
      fail(
        'no such state in ${seconds}s: messages ${s.messages.map((m) => m.text)}, '
        'pending ${s.pending.map((p) => '${p.id} failed=${p.failed} rejected=${p.rejected}')}, '
        'storage ${stack.storage.log.reversed.take(6)}, '
        'api ${stack.api.log.reversed.take(10)}',
      );
    }
  }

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

  test(
    'M.11: a photo and a PDF go through the storage with the message; a '
    'file and a task card of the office come, the card names the task',
    () async {
      final (user, session) = (await stack.db.loadSession())!;
      final taskId = await server.createTask(
        project,
        assigneeId: user.id,
        outletId: outletId,
        dueDate: localDate(DateTime.now(), 'Europe/Warsaw'),
        description: 'Chat card task (integration)',
      );
      await server.setMessenger(project, true);
      await stack.sync.sync();

      final dir = Directory.systemTemp.createTempSync('chat_it');
      addTearDown(() => dir.deleteSync(recursive: true));
      final m = messenger = Messenger(
        api: FallbackClient(stack.apiDio),
        projectId: project,
        userId: user.id,
        retryEvery: const Duration(seconds: 1),
        storage: stack.storageDio,
        uploads: Directory('${dir.path}/uploads'),
        onError: (error, stack) => fail('messenger: $error\n$stack'),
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
      final office = (await m.contacts()).firstWhere(
        (c) => c.role == ChatRole.projectAdmin,
      );
      final chat = await m.openDirect(office.id);
      final bloc = ChatBloc(m, chat.id)..add(const ChatOpened());
      addTearDown(bloc.close);
      await until(bloc, (s) => s.details != null);

      // The phone: a shot of the shelf and a price list.
      final shot = File('${dir.path}/shot.jpg')
        ..writeAsBytesSync(img.encodeJpg(img.Image(width: 640, height: 480)));
      final pdf = File('${dir.path}/prices.pdf')..writeAsBytesSync(utf8Pdf);
      final photo = await m.preparePhoto(shot.path);
      final file = await m.prepareFile(
        PickedFile(path: pdf.path, name: 'prices.pdf'),
      );
      bloc.add(ChatSendRequested('Shelf', attachments: [photo, file]));
      final sent = await until(
        bloc,
        (s) => s.pending.isEmpty && s.messages.any((x) => x.text == 'Shelf'),
        seconds: 60,
      );
      final mine = sent.messages.lastWhere((x) => x.text == 'Shelf');
      expect(mine.attachments.map((a) => a.kind), [
        ChatAttachmentKind.photo,
        ChatAttachmentKind.file,
      ]);
      final stored = (await server.messages(
        project,
        chat.id,
      )).lastWhere((x) => x['text'] == 'Shelf');
      expect(stored['attachments'], hasLength(2));
      // The picture comes back from the storage (the preview is the original until the worker
      // makes `_400`; there is no worker on the stand).
      expect(
        await m.imageBytes(chat.id, mine.attachments.first, preview: false),
        hasLength(photo.sizeBytes),
      );

      // The office: a file and the card of the task.
      await server.sendMessage(
        project,
        chat.id,
        'Do this today',
        entity: {'kind': 'task', 'id': taskId},
        files: [
          (
            type: 'text/csv',
            name: 'stock.csv',
            bytes: 'sku,qty\n1,2\n'.codeUnits,
          ),
        ],
      );
      final got = await until(
        bloc,
        (s) => s.messages.any((x) => x.text == 'Do this today'),
      );
      final theirs = got.messages.lastWhere((x) => x.text == 'Do this today');
      expect(theirs.attachments.single.fileName, 'stock.csv');
      expect(theirs.attachments.single.url, isNotNull);
      final work = FieldWork(
        data: FieldData(stack.db),
        visits: VisitStore(stack.db),
        location: Geolocation(_NoLocation()),
        camera: _NoCamera(),
        photosDirectory: dir,
      );
      final card = await FieldChatCards(
        session: Session(user: user, project: session),
        work: work,
      ).describe(theirs.entity!);
      expect(card?.title, 'Chat card task (integration)');
    },
    // Compressing the photo and three uploads on the emulator take longer than 30 seconds.
    timeout: const Timeout(Duration(minutes: 3)),
  );

  /// The messenger of the signed-in field worker in a direct chat with the office, connected.
  Future<(Messenger, ChatBloc, String)> officeChat(Directory dir) async {
    await server.setMessenger(project, true);
    await stack.sync.sync();
    final user = await stack.userId;
    final m = messenger = Messenger(
      api: FallbackClient(stack.apiDio),
      projectId: project,
      userId: user,
      retryEvery: const Duration(seconds: 1),
      storage: stack.storageDio,
      uploads: Directory('${dir.path}/uploads'),
      onError: (error, trace) => fail('messenger: $error\n$trace'),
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
    final office = (await m.contacts()).firstWhere(
      (c) => c.role == ChatRole.projectAdmin,
    );
    final chat = await m.openDirect(office.id);
    final bloc = ChatBloc(m, chat.id)..add(const ChatOpened());
    addTearDown(bloc.close);
    await until(bloc, (s) => s.details != null);
    return (m, bloc, chat.id);
  }

  /// No network for the phone: REST and the storage fail as a dropped connection, the WebSocket
  /// is closed; [on] false brings all of it back.
  Future<void> offline(Messenger m, bool on) async {
    Break? drop(RequestOptions _) => Break.request;
    stack.api.rule = on ? drop : null;
    stack.storage.rule = on ? drop : null;
    if (on) {
      await m.pause();
    } else {
      final ready = m.readies.first.timeout(const Duration(seconds: 20));
      m.resume();
      await ready;
    }
  }

  test('C-4: without a network the text and the photo wait as «Not sent» and '
      'go once each when it is back; the visits go as usual', () async {
    final dir = Directory.systemTemp.createTempSync('chat_it');
    addTearDown(() => dir.deleteSync(recursive: true));
    final (m, bloc, chatId) = await officeChat(dir);
    final (visitId, _) = await stack.finishVisit();

    await offline(m, true);
    final shot = File('${dir.path}/shot.jpg')
      ..writeAsBytesSync(img.encodeJpg(img.Image(width: 640, height: 480)));
    final photo = await m.preparePhoto(shot.path);
    bloc
      ..add(const ChatSendRequested('No network here'))
      ..add(ChatSendRequested('The shelf', attachments: [photo]));
    final waiting = await until(
      bloc,
      (s) => s.pending.length == 2 && s.pending.every((p) => p.failed),
    );
    expect(waiting.pending.map((p) => p.text), [
      'No network here',
      'The shelf',
    ]);
    expect(m.offline, isTrue);
    // The visit waits in the outbox as well: the messenger does not hold it.
    expect(await stack.outboxSize(), greaterThan(0));

    await offline(m, false);
    final sent = await until(
      bloc,
      (s) =>
          s.pending.isEmpty &&
          s.messages.any((x) => x.text == 'The shelf') &&
          s.messages.any((x) => x.text == 'No network here'),
      seconds: 60,
    );
    expect(m.offline, isFalse);
    final texts = await server.messageTexts(project, chatId);
    expect(texts.where((t) => t == 'No network here'), hasLength(1));
    expect(texts.where((t) => t == 'The shelf'), hasLength(1));
    expect(
      sent.messages.lastWhere((x) => x.text == 'The shelf').attachments,
      hasLength(1),
    );

    await stack.sync.sync();
    expect(await stack.outboxSize(), 0);
    expect(
      await server.visitIds(project, await stack.userId),
      contains(visitId),
    );
  }, timeout: const Timeout(Duration(minutes: 3)));

  test(
    'C-5: the phone is away while the office writes three messages; back, '
    'it has them in order, without doubles, and the counter is right',
    () async {
      final dir = Directory.systemTemp.createTempSync('chat_it');
      addTearDown(() => dir.deleteSync(recursive: true));
      final (m, bloc, chatId) = await officeChat(dir);
      await server.sendMessage(project, chatId, 'Before');
      final seen = await until(
        bloc,
        (s) => s.messages.any((x) => x.text == 'Before'),
      );
      await bloc.close();
      // The screen marks it read in the background: done here before the network goes, so the
      // counter below counts only what came while away.
      await m.markRead(
        chatId,
        seen.messages.lastWhere((x) => x.text == 'Before').seq,
      );

      await offline(m, true);
      for (final text in ['One', 'Two', 'Three']) {
        await server.sendMessage(project, chatId, text);
      }

      await offline(m, false);
      await m.refreshChats();
      final unread = m.chats!.chats.firstWhere((c) => c.id == chatId);
      expect(unread.unreadCount, 3);

      final again = ChatBloc(m, chatId)..add(const ChatOpened());
      addTearDown(again.close);
      final got = await until(
        again,
        (s) => s.messages.any((x) => x.text == 'Three'),
      );
      final texts = got.messages.map((x) => x.text).toList();
      expect(
        texts.where((t) => ['Before', 'One', 'Two', 'Three'].contains(t)),
        ['Before', 'One', 'Two', 'Three'],
      );
      // Each once on the server too: the phone sent nothing twice.
      final stored = await server.messageTexts(project, chatId);
      for (final t in ['Before', 'One', 'Two', 'Three']) {
        expect(stored.where((x) => x == t), hasLength(1), reason: t);
      }
      // Opened, the chat is read: the counter goes to zero.
      final read = await m
          .watchChats()
          .map((l) => l.chats.firstWhere((c) => c.id == chatId).unreadCount)
          .firstWhere((n) => n == 0)
          .timeout(const Duration(seconds: 20));
      expect(read, 0);
    },
    timeout: const Timeout(Duration(minutes: 2)),
  );
}

/// A tiny PDF: the storage takes any bytes of the declared type.
final utf8Pdf = '%PDF-1.4\n%%EOF\n'.codeUnits;

class _NoCamera implements CameraSource {
  @override
  Future<CameraSession> open() =>
      Future.error(const CameraUnavailableException('no_camera'));
}

class _NoLocation implements LocationPlatform {
  @override
  Future<bool> serviceEnabled() async => false;

  @override
  Future<LocationAccess> access() async => LocationAccess.refused;

  @override
  Future<LocationAccess> requestAccess() async => LocationAccess.refused;

  @override
  Future<LocationFix> currentPosition(Duration timeLimit) =>
      Future.error(StateError('no location'));

  @override
  Future<void> openSettings() async {}
}
