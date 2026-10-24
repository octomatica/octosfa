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
    expect(uploads.listSync(recursive: true).whereType<File>(), isEmpty);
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
      final photo = await again.preparePhoto(file('shot.jpg', 2));
      expect(File('${uploads.path}/left.jpg').existsSync(), isFalse);
      expect(File(photo.path).existsSync(), isTrue);
      await again.dispose();
      expect(File(photo.path).existsSync(), isFalse);
      expect(uploads.listSync(recursive: true), isEmpty);
    },
  );

  test('a messenger closing after the next one is made deletes only its own '
      'copies (the switch off and on again)', () async {
    final old = await messenger.preparePhoto(file('old.jpg', 2));
    final next = fakeMessenger(server, FakeSockets(), uploads: uploads);
    final photo = await next.preparePhoto(file('new.jpg', 2));
    await messenger.dispose();
    expect(File(old.path).existsSync(), isFalse);
    expect(File(photo.path).existsSync(), isTrue);
    await next.dispose();
  });

  test('a large file has time to go on a slow network: the limit of the '
      'upload grows with its size', () async {
    expect(chatUploadTimeout(0), const Duration(minutes: 1));
    expect(
      chatUploadTimeout(maxChatFileBytes),
      greaterThan(const Duration(minutes: 10)),
    );
    final pdf = await messenger.prepareFile(
      PickedFile(path: file('price.pdf', 9), name: 'price.pdf'),
    );
    messenger.send(teamChat, '', attachments: [pdf]);
    await until(() => messenger.pending(teamChat).isEmpty);
    expect(server.storagePuts.single.sendTimeout, chatUploadTimeout(9));
  });

  test(
    '409 on complete: once more with a new link, then the message goes',
    () async {
      final photo = await messenger.preparePhoto(file('shot.jpg', 4));
      server.storageLoses = true;
      messenger.send(teamChat, '', attachments: [photo]);
      await until(() => messenger.pending(teamChat).isEmpty);
      expect(server.count('POST', '/${photo.id}/upload-url'), 2);
      expect(server.count('POST', '/${photo.id}/complete'), 2);
      expect(server.storagePuts, hasLength(2));
    },
  );

  test('an attachment the server has already is not uploaded again', () async {
    final photo = await messenger.preparePhoto(file('shot.jpg', 4));
    server.objects[photo.id] = [7, 7, 7, 7];
    server.attachments[photo.id] = {
      'id': photo.id,
      'kind': 'photo',
      'content_type': 'image/jpeg',
      'size_bytes': 4,
      'file_name': photo.fileName,
      'uploaded': true,
    };
    messenger.send(teamChat, '', attachments: [photo]);
    await until(() => messenger.pending(teamChat).isEmpty);
    expect(server.storagePuts, isEmpty);
  });

  test('the attachments are on the server and the answer to the message is '
      'lost: the retry sends only the message', () async {
    final photo = await messenger.preparePhoto(file('shot.jpg', 4));
    server.loseNextAnswer = true;
    final message = messenger.send(teamChat, '', attachments: [photo]);
    await until(() => messenger.pending(teamChat).isEmpty);
    expect(server.puts[message.id], 2);
    expect(server.count('POST', '/${photo.id}/upload-url'), 1);
    expect(server.count('POST', '/${photo.id}/complete'), 1);
    expect(server.chats[teamChat]!.messages, hasLength(1));
  });

  test('a long name is cut to 255 with its extension; the copy of the picker '
      'is deleted', () async {
    final long = '${'a' * 300}.pdf';
    final source = file('picked.pdf', 3);
    final upload = await messenger.prepareFile(
      PickedFile(path: source, name: long, temporary: true),
    );
    expect(upload.fileName, hasLength(maxChatFileNameLength));
    expect(upload.fileName, endsWith('a.pdf'));
    expect(File(source).existsSync(), isFalse);
    expect(chatFileName('short.csv'), 'short.csv');

    // A refused one too; a file of the person's own is kept.
    final refused = file('notes.docx', 3);
    await expectLater(
      messenger.prepareFile(
        PickedFile(path: refused, name: 'notes.docx', temporary: true),
      ),
      throwsA(isA<ChatUploadException>()),
    );
    expect(File(refused).existsSync(), isFalse);
    final own = file('own.csv', 3);
    await messenger.prepareFile(PickedFile(path: own, name: 'own.csv'));
    expect(File(own).existsSync(), isTrue);
  });

  test('a photo or a file over its limit says which: the name does not '
      'decide', () async {
    final big = File('${picked.path}/photo-report.pdf')..createSync();
    final raf = big.openSync(mode: FileMode.write)
      ..setPositionSync(maxChatFileBytes)
      ..writeByteSync(1);
    raf.closeSync();
    await expectLater(
      messenger.prepareFile(
        PickedFile(path: big.path, name: 'photo-report.pdf'),
      ),
      throwsA(
        isA<ChatUploadException>().having(
          (e) => e.kind,
          'kind',
          ChatAttachmentKind.file,
        ),
      ),
    );
  });

  test('a file is downloaded once into the folder of the messenger', () async {
    server.objects['f1'] = [1, 2, 3];
    server.attachments['f1'] = {
      'id': 'f1',
      'kind': 'file',
      'content_type': 'text/csv',
      'size_bytes': 3,
      'file_name': 'a/b.csv',
      'uploaded': true,
    };
    final a = ChatAttachment.fromJson(
      server.attachment(
        'f1',
        kind: 'file',
        contentType: 'text/csv',
        fileName: 'a/b.csv',
      ),
    );
    final first = await messenger.download(teamChat, a);
    expect(first.path, startsWith(uploads.path));
    expect(first.path, endsWith('/a_b.csv'));
    expect(first.readAsBytesSync(), [1, 2, 3]);
    await messenger.download(teamChat, a);
    expect(server.reads['f1'], 1);
  });

  test('discarding a copy already gone is quiet', () async {
    final photo = await messenger.preparePhoto(file('shot.jpg', 2));
    File(photo.path).deleteSync();
    await messenger.discard(photo);
  });
}
