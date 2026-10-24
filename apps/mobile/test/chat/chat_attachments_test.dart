import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/api/generated/export.dart';
import 'package:sfa/chat/chat_attachments.dart';
import 'package:sfa/chat/messenger.dart';

import '../helpers/chat.dart';

/// Photos and files of the messenger on the phone: prepared into its folder, uploaded by the link
/// before the message goes, links read again when they expire (ADR-0106, ADR-0114).
void main() {
  late FakeChatServer server;
  late FakeSockets sockets;
  late Messenger messenger;
  late Directory uploads;
  late Directory picked;

  /// Waits for [done]: files are read and deleted on real IO, which takes its own time.
  Future<void> until(bool Function() done) async {
    for (var i = 0; i < 200 && !done(); i++) {
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
    expect(done(), isTrue);
  }

  String file(String name, int size) {
    final f = File('${picked.path}/$name')
      ..writeAsBytesSync(List.filled(size, 7));
    return f.path;
  }

  setUp(() {
    server = FakeChatServer()..seed();
    sockets = FakeSockets();
    uploads = Directory.systemTemp.createTempSync('chat_uploads');
    picked = Directory.systemTemp.createTempSync('picked');
    messenger = fakeMessenger(
      server,
      sockets,
      uploads: uploads,
      retryEvery: const Duration(milliseconds: 20),
    );
  });

  tearDown(() async {
    await messenger.dispose();
    if (picked.existsSync()) picked.deleteSync(recursive: true);
  });

  test('the type of a file comes from its name', () {
    expect(chatFileType('Report.PDF'), 'application/pdf');
    expect(chatFileType('a.xlsx'), chatFileTypes['xlsx']);
    expect(chatFileType('a.xls'), 'application/vnd.ms-excel');
    expect(chatFileType('a.csv'), 'text/csv');
    expect(chatFileType('a.docx'), isNull);
    expect(chatFileType('noextension'), isNull);
  });

  test('a photo and a file are uploaded, then the message goes with them; '
      'the copies on the phone are deleted', () async {
    final photo = await messenger.preparePhoto(file('shot.jpg', 5));
    expect(photo.kind, ChatAttachmentKind.photo);
    expect(photo.contentType, 'image/jpeg');
    expect(photo.sizeBytes, 5);
    expect(File('${picked.path}/shot.jpg').existsSync(), isFalse);
    final pdf = await messenger.prepareFile(
      PickedFile(path: file('price.pdf', 9), name: 'price.pdf'),
    );
    expect(pdf.kind, ChatAttachmentKind.file);
    expect(pdf.fileName, 'price.pdf');

    final sent = <ChatMessage>[];
    messenger.sent.listen(sent.add);
    final message = messenger.send(teamChat, '', attachments: [photo, pdf]);
    expect(messenger.pending(teamChat).single.attachments, [photo, pdf]);
    await until(() => sent.isNotEmpty);

    expect(messenger.pending(teamChat), isEmpty);
    expect(server.objects[photo.id], hasLength(5));
    expect(server.objects[pdf.id], hasLength(9));
    expect(server.attachments[photo.id]!['uploaded'], isTrue);
    final m = sent.single;
    expect(m.id, message.id);
    expect(m.attachments.map((a) => a.id), [photo.id, pdf.id]);
    await until(() => !File(photo.path).existsSync());
    expect(File(pdf.path).existsSync(), isFalse);
  });

  test('offline the attachments wait with the message and go once when the '
      'network is back', () async {
    final photo = await messenger.preparePhoto(file('shot.jpg', 4));
    server.offline = true;
    messenger.send(teamChat, 'Shelf', attachments: [photo]);
    await until(() => messenger.pending(teamChat).single.failed);
    expect(File(photo.path).existsSync(), isTrue);

    server.offline = false;
    await until(() => messenger.pending(teamChat).isEmpty);
    expect(server.count('POST', '/${photo.id}/complete'), 1);
    expect(
      server.chats[teamChat]!.messages.single['attachments'],
      hasLength(1),
    );
  });

  test('an upload the storage refused goes again with a new link', () async {
    final photo = await messenger.preparePhoto(file('shot.jpg', 4));
    server.storageFails = true;
    messenger.send(teamChat, '', attachments: [photo]);
    await until(() => messenger.pending(teamChat).isEmpty);
    expect(server.count('POST', '/${photo.id}/upload-url'), 2);
  });

  test(
    'a read-only chat refuses the upload: «Not sent», no retry by itself',
    () async {
      final photo = await messenger.preparePhoto(file('shot.jpg', 4));
      server.chats[teamChat]!.canWrite = false;
      messenger.send(teamChat, '', attachments: [photo]);
      await Future<void>.delayed(const Duration(milliseconds: 80));
      final pending = messenger.pending(teamChat).single;
      expect(pending.rejected, isTrue);
      expect(server.count('POST', '/upload-url'), 1);
    },
  );

  test('a file of another type or over 20 MB is not taken', () async {
    await expectLater(
      messenger.prepareFile(
        PickedFile(path: file('notes.docx', 3), name: 'notes.docx'),
      ),
      throwsA(
        isA<ChatUploadException>().having(
          (e) => e.problem,
          'problem',
          ChatUploadProblem.wrongType,
        ),
      ),
    );
    final big = File('${picked.path}/big.csv')..createSync();
    final raf = big.openSync(mode: FileMode.write)
      ..setPositionSync(maxChatFileBytes)
      ..writeByteSync(1);
    raf.closeSync();
    await expectLater(
      messenger.prepareFile(PickedFile(path: big.path, name: 'big.csv')),
      throwsA(
        isA<ChatUploadException>().having(
          (e) => e.problem,
          'problem',
          ChatUploadProblem.tooLarge,
        ),
      ),
    );
  });

  test('a photo over 2 MB after compression is not taken', () async {
    final big = File('${picked.path}/big.jpg')..createSync();
    final raf = big.openSync(mode: FileMode.write)
      ..setPositionSync(maxChatPhotoBytes)
      ..writeByteSync(1);
    raf.closeSync();
    await expectLater(
      messenger.preparePhoto(big.path),
      throwsA(
        isA<ChatUploadException>().having(
          (e) => e.problem,
          'problem',
          ChatUploadProblem.tooLarge,
        ),
      ),
    );
    expect(uploads.listSync(), isEmpty);
  });

  test('an expired link is read again before the picture', () async {
    server.objects['p1'] = [1, 2, 3];
    server.attachments['p1'] = {
      'id': 'p1',
      'kind': 'photo',
      'content_type': 'image/jpeg',
      'size_bytes': 3,
      'file_name': 'p.jpg',
      'uploaded': true,
    };
    final old = ChatAttachment.fromJson(
      server.attachment(
        'p1',
        linksExpireAt: server.clock().subtract(const Duration(minutes: 1)),
      ),
    );
    final bytes = await messenger.imageBytes(teamChat, old, preview: false);
    expect(bytes, [1, 2, 3]);
    expect(server.count('GET', '/attachments/p1'), 1);

    // A fresh link is used as it is.
    final fresh = ChatAttachment.fromJson(server.attachment('p1'));
    await messenger.imageBytes(teamChat, fresh, preview: false);
    expect(server.count('GET', '/attachments/p1'), 1);
  });

  test(
    'the folder of a lost queue is emptied, and so is it on dispose',
    () async {
      await messenger.dispose();
      uploads.createSync();
      File('${uploads.path}/left.jpg').writeAsBytesSync([1]);
      final again = fakeMessenger(server, FakeSockets(), uploads: uploads);
      await again.preparePhoto(file('shot.jpg', 2));
      expect(File('${uploads.path}/left.jpg').existsSync(), isFalse);
      expect(uploads.listSync(), hasLength(1));
      await again.dispose();
      expect(uploads.existsSync(), isFalse);
    },
  );
}
