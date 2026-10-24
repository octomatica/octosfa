import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/push/push_data.dart';

import '../helpers/push.dart';

const _fixturesDir = '../../contracts/fixtures/push';

/// The data of a push (`contracts/push.schema.json`, ADR-0118 p. 6) as the app reads it.
void main() {
  group('shared fixtures', () {
    final files = Directory(_fixturesDir).listSync().whereType<File>().toList()
      ..sort((a, b) => a.path.compareTo(b.path));

    test('are there', () => expect(files, isNotEmpty));

    for (final file in files) {
      final fixture = jsonDecode(file.readAsStringSync()) as Map;
      final parses = (fixture['expect'] as Map)['device_parses'] as bool;
      test('${file.uri.pathSegments.last}: '
          '${parses ? 'read' : 'skipped'}', () {
        final data = (fixture['data'] as Map).cast<String, Object?>();
        expect(parsePush(data) != null, parses);
      });
    }
  });

  test('a new task and a silent sync ask for a sync, messages do not', () {
    expect(asksSync(parsePush(taskPush('t1'))!), isTrue);
    expect(asksSync(parsePush(syncPush())!), isTrue);
    expect(asksSync(parsePush(chatPush('c1'))!), isFalse);
    expect(asksSync(parsePush({...taskPush('t1'), 'sync': '0'})!), isFalse);
  });

  test('targets, channels and groups', () {
    final task = PushTarget.of(parsePush(taskPush('t1'))!)! as OpenTask;
    expect(task.taskId, 't1');
    expect(task.projectId, pushProject);
    final chat =
        PushTarget.of(parsePush(chatPush('c1', type: 'chat.announcement'))!)!
            as OpenChat;
    expect(chat.chatId, 'c1');
    expect(PushTarget.of(parsePush(syncPush())!), isNull);

    expect(channelOf(parsePush(taskPush('t1'))!), PushChannel.tasks);
    expect(channelOf(parsePush(chatPush('c1'))!), PushChannel.messages);
    expect(channelOf(parsePush(syncPush())!), isNull);
    expect(chatOf(parsePush(chatPush('c1'))!), 'c1');
    expect(chatOf(parsePush(taskPush('t1'))!), isNull);
  });

  test('notice ids: stable, positive, one per chat and per task', () {
    final a1 = noticeId(parsePush(chatPush('c1'))!);
    final a2 = noticeId(parsePush(chatPush('c1', type: 'chat.announcement'))!);
    final b = noticeId(parsePush(chatPush('c2'))!);
    final t = noticeId(parsePush(taskPush('c1'))!);
    expect(a1, a2);
    expect({a1, b, t}, hasLength(3));
    expect(a1, inInclusiveRange(0, 0x7fffffff));
    // FNV-1a of `chat:c1`: the same in every start of the app.
    expect(a1, 0x40b1ac83);
    expect(noticeId(parsePush(syncPush())!), isNonNegative);
  });
}
