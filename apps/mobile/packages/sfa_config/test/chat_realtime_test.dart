import 'dart:convert';
import 'dart:io';

import 'package:sfa_config/sfa_config.dart';
import 'package:test/test.dart';

// Frames of the messenger WebSocket (ADR-0103); @sfa/config runs the same files.
const _fixturesDir = '../../../../contracts/fixtures/realtime';

void main() {
  final fixtures =
      (Directory(_fixturesDir).listSync().whereType<File>().toList()
            ..sort((a, b) => a.path.compareTo(b.path)))
          .where((f) => f.path.endsWith('.json'))
          .map((f) => jsonDecode(f.readAsStringSync()) as Map<String, Object?>)
          .toList();

  Object parse(Map<String, Object?> fixture, Map<String, Object?> frame) =>
      fixture['side'] == 'client'
      ? ClientFrame.fromJson(frame)
      : ServerFrame.fromJson(frame);

  Map<String, Object?> toJson(Object frame) => switch (frame) {
    ClientFrame() => frame.toJson(),
    ServerFrame() => frame.toJson(),
    _ => throw StateError('not a frame'),
  };

  group('realtime fixtures', () {
    test('are found', () => expect(fixtures, isNotEmpty));

    for (final fixture in fixtures) {
      final expected = fixture['expect'] as Map<String, Object?>;
      final frame = fixture['frame'] as Map<String, Object?>;
      test(fixture['name'], () {
        if (expected['device_parses'] != true) {
          expect(() => parse(fixture, frame), throwsFormatException);
          return;
        }
        // Parsed, it survives a JSON round trip.
        final first = toJson(parse(fixture, frame));
        expect(toJson(parse(fixture, first)), first);
      });
    }
  });

  test('an event reads into its own class', () {
    final event = ServerFrame.fromJson({
      'type': 'message.created',
      'chat_id': 'c',
      'message_id': 'm',
      'seq': 3.0,
      'author_id': 'a',
    });
    expect(
      event,
      isA<MessageCreatedEvent>()
          .having((e) => e.seq, 'seq', 3)
          .having((e) => e.chatId, 'chatId', 'c'),
    );
    expect(const AuthFrame(token: 't', projectId: 'p').toJson(), {
      'type': 'auth',
      'token': 't',
      'project_id': 'p',
    });
    expect(CloseReason.fromJson('token_expired'), CloseReason.tokenExpired);
  });
}
