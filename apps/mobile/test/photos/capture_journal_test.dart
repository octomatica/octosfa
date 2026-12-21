import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/photos/capture_journal.dart';

/// ADR-0147 p. 4, PC-3: frames of a series the app was killed on are deleted at the next start.
void main() {
  late Directory dir;
  late CaptureJournal journal;

  setUp(() {
    dir = Directory.systemTemp.createTempSync('sfa_journal_test');
    journal = CaptureJournal(File('${dir.path}/camera_frames'));
  });
  tearDown(() => dir.deleteSync(recursive: true));

  String frame(String name, {bool processing = false}) {
    final path = '${dir.path}/cache/$name';
    File(path)
      ..createSync(recursive: true)
      ..writeAsStringSync('frame');
    if (processing) {
      File('$path.resized.jpg').writeAsStringSync('resized');
      File('$path.processing').writeAsStringSync('result');
    }
    return path;
  }

  List<String> cache() => [
    for (final f in Directory('${dir.path}/cache').listSync())
      f.path.split('/').last,
  ]..sort();

  test(
    'frames are recorded in order and survive a new journal over the same file',
    () {
      journal
        ..record('/cache/a.jpg')
        ..record('/cache/b.jpg');

      expect(CaptureJournal(journal.file).read(), [
        '/cache/a.jpg',
        '/cache/b.jpg',
      ]);
    },
  );

  test(
    'cleanUp deletes every recorded frame with the files of its processing',
    () async {
      final a = frame('a.jpg');
      final b = frame('b.jpg', processing: true);
      frame('other.jpg');
      journal
        ..record(a)
        ..record(b);

      await journal.cleanUp();

      expect(cache(), ['other.jpg']);
      expect(journal.file.existsSync(), isFalse);
      expect(journal.read(), isEmpty);
    },
  );

  test('cleanUp without a journal does nothing', () async {
    await journal.cleanUp();

    expect(journal.file.existsSync(), isFalse);
  });

  test('a recorded frame already gone is no error', () async {
    journal.record('${dir.path}/cache/gone.jpg');

    await journal.cleanUp();

    expect(journal.read(), isEmpty);
  });

  test('a frame recorded while cleanUp runs is kept', () async {
    final a = frame('a.jpg');
    final late = '${dir.path}/cache/late.jpg';
    journal = CaptureJournal(
      journal.file,
      deleteFile: (path) async {
        if (path == a) journal.record(late);
        final file = File(path);
        if (file.existsSync()) file.deleteSync();
      },
    );
    journal.record(a);

    await journal.cleanUp();

    expect(journal.read(), [late]);
  });

  test('delete removes the given frames and keeps the others', () async {
    final a = frame('a.jpg', processing: true);
    final b = frame('b.jpg');
    journal
      ..record(a)
      ..record(b);

    await journal.delete([a]);

    expect(cache(), ['b.jpg']);
    expect(journal.read(), [b]);

    await journal.delete([b]);

    expect(cache(), isEmpty);
    expect(journal.file.existsSync(), isFalse);
  });

  test(
    'a frame that cannot be deleted is reported and kept for the next start',
    () async {
      final stuck = frame('stuck.jpg');
      final a = frame('a.jpg');
      journal = CaptureJournal(
        journal.file,
        deleteFile: (path) async {
          if (path == stuck) throw FileSystemException('busy', path);
          final file = File(path);
          if (file.existsSync()) file.deleteSync();
        },
      );
      journal
        ..record(stuck)
        ..record(a);
      final errors = <Object>[];

      await journal.cleanUp(onError: (e, _) => errors.add(e));

      expect(errors, hasLength(1));
      expect(journal.read(), [stuck]);
      expect(File(a).existsSync(), isFalse);
    },
  );
}
