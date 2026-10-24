import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/api/generated/export.dart';
import 'package:sfa/chat/chat_attachments.dart';
import 'package:sfa/chat/messenger.dart';
import 'package:sfa/device/file_opener.dart';
import 'package:sfa/device/links.dart';
import 'package:sfa/features/chat/chat_cards.dart';
import 'package:sfa/features/chat/chat_media.dart';
import 'package:sfa/features/chat/chat_screen.dart';
import 'package:sfa/features/chat/chat_tools.dart';
import 'package:sfa/features/chat/chats_tab.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/photos/gallery.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/chat.dart';
import '../helpers/fake_api.dart' show userId;
import '../helpers/field_harness.dart';

/// Photos, files and cards in a chat (RFC-4 «Мессенджер», ADR-0114; scenarios C-1, C-3, C-8 of
/// messenger.md).
void main() {
  late FakeChatServer server;
  late Messenger messenger;
  late Directory dir;
  late _Links links;
  late _Files files;
  late _Gallery gallery;
  late _Cards cards;
  FileOpener? opener;

  setUp(() {
    // Pictures are cached by attachment id across tests.
    imageCache
      ..clear()
      ..clearLiveImages();
    server = FakeChatServer()..seed();
    dir = Directory.systemTemp.createTempSync('chat_media');
    messenger = fakeMessenger(
      server,
      FakeSockets(),
      uploads: Directory('${dir.path}/uploads'),
    );
    links = _Links();
    opener = null;
    files = _Files(dir);
    gallery = _Gallery(dir);
    cards = _Cards();
  });

  ChatTools tools() => ChatTools(
    camera: FakeCamera(dir),
    gallery: gallery,
    files: files,
    links: links,
    opener: opener,
    cards: cards,
  );

  Widget app(Widget home, {Locale? locale}) => MaterialApp(
    locale: locale,
    localizationsDelegates: AppLocalization.delegates,
    supportedLocales: AppLocalization.locales,
    theme: SfaTheme.light(),
    home: home,
  );

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 10; i++) {
      await tester.pump(const Duration(milliseconds: 50));
    }
  }

  /// Lets files be read and written: real IO goes on outside the fake time.
  Future<void> io(WidgetTester tester) async {
    for (var i = 0; i < 15; i++) {
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 20)),
      );
      await tester.pump(const Duration(milliseconds: 50));
    }
  }

  void chatTest(String description, Future<void> Function(WidgetTester) body) =>
      testWidgets(description, (tester) async {
        try {
          await body(tester);
        } finally {
          await tester.pumpWidget(const SizedBox());
          await tester.runAsync(messenger.dispose);
          await tester.pump(const Duration(seconds: 1));
        }
      });

  Future<void> openChat(
    WidgetTester tester,
    String chatId, {
    Locale? locale,
    bool withTools = true,
  }) async {
    messenger.resume();
    await tester.pumpWidget(
      app(
        ChatScreen(
          messenger: messenger,
          chatId: chatId,
          tools: withTools ? tools() : null,
          clock: server.clock,
        ),
        locale: locale,
      ),
    );
    await settle(tester);
  }

  chatTest('C-3: photos, a file and one deleted after the storage period; '
      'a file opens by a fresh link', (tester) async {
    server.write(
      announcementsChat,
      adminId,
      'New price list',
      attachments: [
        server.attachment('p1'),
        server.attachment('p2'),
        server.attachment(
          'f1',
          kind: 'file',
          contentType: 'application/pdf',
          fileName: 'prices.pdf',
          size: 1572864,
        ),
        server.attachment('p3', deleted: true),
      ],
    );
    await openChat(tester, announcementsChat);

    expect(find.byKey(const Key('attachment.p1')), findsOneWidget);
    expect(find.byKey(const Key('attachment.p2')), findsOneWidget);
    expect(find.text('prices.pdf'), findsOneWidget);
    expect(find.text('1.5 MB'), findsOneWidget);
    expect(find.text('Deleted after the storage period'), findsOneWidget);

    await tester.tap(find.text('prices.pdf'));
    await settle(tester);
    expect(links.opened.single.path, '/chat/f1');
  });

  chatTest('on Android a file is downloaded into the messenger\'s folder and '
      'opened from there, not by its link (no copy in Downloads)', (
    tester,
  ) async {
    final local = _Opener();
    opener = local;
    server.objects['f1'] = [1, 2, 3, 4];
    server.attachments['f1'] = {
      'id': 'f1',
      'kind': 'file',
      'content_type': 'application/pdf',
      'size_bytes': 4,
      'file_name': 'prices.pdf',
      'uploaded': true,
    };
    server.write(
      teamChat,
      supervisorId,
      '',
      attachments: [
        server.attachment(
          'f1',
          kind: 'file',
          contentType: 'application/pdf',
          fileName: 'prices.pdf',
          size: 4,
        ),
      ],
    );
    await openChat(tester, teamChat);
    await tester.tap(find.text('prices.pdf'));
    await io(tester);
    expect(links.opened, isEmpty);
    final (path, type) = local.opened.single;
    expect(type, 'application/pdf');
    expect(path, startsWith('${dir.path}/uploads/'));
    expect(path, endsWith('/prices.pdf'));
    expect(File(path).readAsBytesSync(), [1, 2, 3, 4]);

    // Closed with the messenger.
    await tester.pumpWidget(const SizedBox());
    await tester.runAsync(messenger.dispose);
    expect(File(path).existsSync(), isFalse);
  });

  chatTest('C-8 in Russian: «Удалено по сроку хранения»; the text stays', (
    tester,
  ) async {
    server.write(
      teamChat,
      supervisorId,
      'Фото полки',
      attachments: [server.attachment('p1', deleted: true)],
    );
    await openChat(tester, teamChat, locale: const Locale('ru'));
    expect(find.text('Фото полки'), findsOneWidget);
    expect(find.text('Удалено по сроку хранения'), findsOneWidget);
    expect(find.byKey(const Key('attachment.p1')), findsNothing);
  });

  chatTest('a file that cannot be opened says so', (tester) async {
    links.result = false;
    server.write(
      teamChat,
      supervisorId,
      '',
      attachments: [
        server.attachment(
          'f1',
          kind: 'file',
          contentType: 'text/csv',
          fileName: 'stock.csv',
          size: 2048,
        ),
      ],
    );
    await openChat(tester, teamChat);
    expect(find.text('2 KB'), findsOneWidget);
    await tester.tap(find.text('stock.csv'));
    await settle(tester);
    expect(
      find.text('Could not open the file. Try again when the phone is online.'),
      findsOneWidget,
    );
  });

  chatTest('a tap on a photo opens it full screen', (tester) async {
    server.objects['p1'] = testJpeg();
    server.objects['p2'] = testJpeg();
    server.write(
      teamChat,
      supervisorId,
      '',
      attachments: [server.attachment('p1'), server.attachment('p2')],
    );
    await openChat(tester, teamChat);
    await tester.tap(find.byKey(const Key('attachment.p2')));
    await settle(tester);
    expect(find.byType(ChatPhotoViewer), findsOneWidget);
    expect(find.text('2 of 2'), findsOneWidget);
  });

  chatTest('a photo whose original did not load shows its preview and loads '
      'again on a tap', (tester) async {
    server.objects['p1'] = testJpeg();
    server.write(
      teamChat,
      supervisorId,
      '',
      attachments: [server.attachment('p1')],
    );
    await openChat(tester, teamChat);
    // The preview is in the cache; the original is not in the storage.
    server.missing.add('p1');
    await tester.tap(find.byKey(const Key('attachment.p1')));
    await io(tester);
    expect(find.byKey(const Key('chat.photo.p1.retry')), findsOneWidget);
    expect(
      find.text('The photo did not load. Tap to try again.'),
      findsOneWidget,
    );

    server.missing.clear();
    await tester.tap(find.byKey(const Key('chat.photo.p1.retry')));
    await io(tester);
    expect(find.byKey(const Key('chat.photo.p1.retry')), findsNothing);
    expect(server.reads['p1'], greaterThanOrEqualTo(1));
  });

  chatTest('C-1: a card of a task names it and opens its screen; one the '
      'phone does not have says so', (tester) async {
    cards.known['task:t1'] = const ChatCard(
      title: 'Put the new planogram',
      subtitle: 'Sosedi',
    );
    server.write(
      teamChat,
      supervisorId,
      'Please do it today',
      entity: {'kind': 'task', 'id': 't1'},
    );
    server.write(
      teamChat,
      supervisorId,
      'And this one',
      entity: {'kind': 'outlet', 'id': 'o9'},
    );
    await openChat(tester, teamChat);
    expect(find.text('Put the new planogram'), findsOneWidget);
    expect(find.text('Sosedi'), findsOneWidget);

    await tester.tap(find.byKey(const Key('entity.task.t1')));
    await settle(tester);
    expect(cards.opened, ['task:t1']);

    await tester.tap(find.byKey(const Key('entity.outlet.o9')));
    await settle(tester);
    expect(find.text('It is not on this phone.'), findsOneWidget);
  });

  chatTest(
    'without tools a card shows only its kind and there is no «Attach»',
    (tester) async {
      server.write(
        teamChat,
        supervisorId,
        'Look',
        entity: {'kind': 'visit', 'id': 'v1'},
      );
      await openChat(tester, teamChat, withTools: false);
      expect(find.text('Visit'), findsOneWidget);
      expect(find.byKey(const Key('entity.visit.v1')), findsNothing);
      expect(find.byKey(const Key('chat.attach')), findsNothing);
    },
  );

  chatTest('a file from the picker and a photo from the gallery go with the '
      'message; one can be taken out before', (tester) async {
    await openChat(tester, teamChat);

    files.next = [
      PickedFile(path: files.make('report.pdf', 10), name: 'report.pdf'),
    ];
    await tester.tap(find.byKey(const Key('chat.attach')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('chat.attach.file')));
    await io(tester);
    expect(find.byKey(const Key('chat.attachments')), findsOneWidget);
    expect(find.text('report.pdf'), findsOneWidget);

    gallery.count = 2;
    await tester.tap(find.byKey(const Key('chat.attach')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('chat.attach.gallery')));
    await io(tester);
    final chips = find.descendant(
      of: find.byKey(const Key('chat.attachments')),
      matching: find.byWidgetPredicate(
        (w) =>
            '${w.key}'.contains('chat.attachment.') &&
            '${w.key}'.endsWith(".remove'>]"),
      ),
    );
    expect(chips, findsNWidgets(3));
    expect(gallery.limits.single, maxChatAttachments - 1);

    // The second photo goes out.
    await tester.tap(chips.at(2));
    await tester.pump();
    expect(chips, findsNWidgets(2));

    await tester.tap(find.byKey(const Key('chat.send')));
    await tester.pump();
    expect(find.byKey(const Key('chat.attachments')), findsNothing);
    await io(tester);

    final sent = server.chats[teamChat]!.messages.single;
    final attachments = sent['attachments']! as List;
    expect(attachments, hasLength(2));
    expect((attachments.first as Map)['file_name'], 'report.pdf');
    expect((attachments.last as Map)['kind'], 'photo');
    expect(find.text('report.pdf'), findsOneWidget);
  });

  chatTest('a shot of the camera is compressed and waits above the input; '
      'the limit of 10 stops «Attach»', (tester) async {
    await openChat(tester, teamChat);
    await tester.tap(find.byKey(const Key('chat.attach')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('chat.attach.camera')));
    await io(tester);
    await tester.tap(find.byKey(const Key('camera.shutter')));
    await io(tester);
    await tester.tap(find.byKey(const Key('camera.done')));
    await io(tester);
    await tester.tap(find.byKey(const Key('camera.close')));
    await io(tester);
    expect(find.byKey(const Key('chat.attachments')), findsOneWidget);

    gallery.count = maxChatAttachments;
    await tester.tap(find.byKey(const Key('chat.attach')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('chat.attach.gallery')));
    await io(tester);
    expect(gallery.limits.single, maxChatAttachments - 1);
    await tester.tap(find.byKey(const Key('chat.attach')));
    await tester.pumpAndSettle();
    expect(
      find.text('Up to 10 photos and files in one message.'),
      findsOneWidget,
    );
  });

  chatTest('a file of another type is not taken, with the reason', (
    tester,
  ) async {
    await openChat(tester, teamChat);
    files.next = [
      PickedFile(path: files.make('notes.docx', 3), name: 'notes.docx'),
    ];
    await tester.tap(find.byKey(const Key('chat.attach')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('chat.attach.file')));
    await io(tester);
    expect(
      find.text('«notes.docx»: only PDF, Excel and CSV files can be sent.'),
      findsOneWidget,
    );
    expect(find.byKey(const Key('chat.attachments')), findsNothing);
  });

  chatTest('the list names a message without text by its photos or file; a '
      'quote of it says «Attachment»', (tester) async {
    final photo = server.write(
      teamChat,
      supervisorId,
      '',
      attachments: [server.attachment('p1'), server.attachment('p2')],
    );
    server.write(
      directChat,
      supervisorId,
      '',
      attachments: [
        server.attachment(
          'f1',
          kind: 'file',
          contentType: 'application/pdf',
          fileName: 'plan.pdf',
        ),
      ],
    );
    await tester.runAsync(messenger.refreshChats);
    await tester.pumpWidget(
      app(
        Scaffold(
          body: ChatsTab(messenger: messenger, clock: server.clock),
        ),
      ),
    );
    await settle(tester);
    expect(find.text('Irina Kovaleva: 2 photos'), findsOneWidget);
    expect(find.text('plan.pdf'), findsOneWidget);

    server.write(teamChat, userId, 'Done', replyTo: photo['id']! as String);
    await openChat(tester, teamChat);
    expect(find.text('Attachment'), findsOneWidget);
  });

  test('sizes are written in KB up to a megabyte, then in MB', () async {
    final l10n = await AppLocalizations.delegate.load(const Locale('en'));
    expect(fileSize(l10n, 100), '1 KB');
    expect(fileSize(l10n, 1024 * 1024), '1.0 MB');
    final ru = await AppLocalizations.delegate.load(const Locale('ru'));
    expect(fileSize(ru, 20 * 1024 * 1024), '20,0 МБ');
    expect(fileSize(ru, 1468006), '1,4 МБ');
  });
}

class _Opener implements FileOpener {
  final opened = <(String, String)>[];

  @override
  Future<bool> open(String path, String contentType) async {
    opened.add((path, contentType));
    return true;
  }
}

class _Links implements LinkOpener {
  final opened = <Uri>[];
  bool result = true;

  @override
  Future<bool> open(Uri link) async {
    opened.add(link);
    return result;
  }
}

class _Files implements ChatFileSource {
  _Files(this.dir);

  final Directory dir;
  List<PickedFile> next = const [];

  String make(String name, int size) =>
      (File('${dir.path}/$name')..writeAsBytesSync(List.filled(size, 1))).path;

  @override
  Future<List<PickedFile>> pick() async => next;
}

class _Gallery implements MultiGallerySource {
  _Gallery(this.dir);

  final Directory dir;
  int count = 1;
  final limits = <int>[];

  @override
  Future<List<String>> pickMany(int limit) async {
    limits.add(limit);
    return [
      for (var i = 0; i < count; i++)
        (File('${dir.path}/g-$i.jpg')..writeAsBytesSync(testJpeg())).path,
    ];
  }
}

class _Cards implements ChatCards {
  final known = <String, ChatCard>{};
  final opened = <String>[];

  @override
  Future<ChatCard?> describe(ChatEntity entity) async =>
      known['${entity.kind.json}:${entity.id}'];

  @override
  Future<bool> open(BuildContext context, ChatEntity entity) async {
    final key = '${entity.kind.json}:${entity.id}';
    if (!known.containsKey(key)) return false;
    opened.add(key);
    return true;
  }
}
