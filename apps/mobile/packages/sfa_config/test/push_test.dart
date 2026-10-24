import 'dart:convert';
import 'dart:io';

import 'package:sfa_config/sfa_config.dart';
import 'package:test/test.dart';

// The data of a push (ADR-0118); @sfa/config runs the same files.
const _fixturesDir = '../../../../contracts/fixtures/push';

void main() {
  final fixtures =
      (Directory(_fixturesDir).listSync().whereType<File>().toList()
            ..sort((a, b) => a.path.compareTo(b.path)))
          .where((f) => f.path.endsWith('.json'))
          .map((f) => jsonDecode(f.readAsStringSync()) as Map<String, Object?>)
          .toList();

  group('push fixtures', () {
    test('are found', () => expect(fixtures, isNotEmpty));

    for (final fixture in fixtures) {
      final expected = fixture['expect'] as Map<String, Object?>;
      final data = fixture['data'] as Map<String, Object?>;
      test(fixture['name'], () {
        if (expected['device_parses'] != true) {
          expect(() => PushData.fromJson(data), throwsFormatException);
          return;
        }
        // Parsed, it survives a JSON round trip.
        final first = PushData.fromJson(data).toJson();
        expect(PushData.fromJson(first).toJson(), first);
      });
    }
  });

  test('a push reads into its own class; channels by name', () {
    final push = PushData.fromJson({
      'type': 'chat.message',
      'project_id': 'p',
      'chat_id': 'c',
      'message_id': 'm',
    });
    expect(
      push,
      isA<ChatMessagePush>()
          .having((p) => p.chatId, 'chatId', 'c')
          .having((p) => p.projectId, 'projectId', 'p'),
    );
    expect(PushChannel.fromJson('messages'), PushChannel.messages);
    expect(PushChannel.values.map((c) => c.toJson()), [
      'tasks',
      'messages',
      'announcements',
    ]);
  });
}
