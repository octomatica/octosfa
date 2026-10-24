import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/auth/auth_errors.dart';
import 'package:sfa/chat/chat_realtime.dart';
import 'package:sfa_config/sfa_config.dart' show MessageCreatedEvent;

import '../helpers/chat.dart';
import '../helpers/fake_api.dart' show projectId;

/// The client of the messenger's WebSocket (ADR-0103, ADR-0109 p. 2).
void main() {
  late FakeSockets sockets;
  late List<String> tokens;
  late int refreshes;
  final now = DateTime.utc(2026, 10, 24, 10);

  ChatRealtime realtime({Future<String> Function()? token}) => ChatRealtime(
    uri: Uri.parse('wss://api.test/api/mobile/v1/realtime'),
    projectId: projectId,
    token: token ?? () async => tokens.last,
    refreshToken: () async {
      refreshes++;
      tokens.add('access-${tokens.length + 1}');
      return tokens.last;
    },
    connect: sockets.connect,
    backoff: (_) => Duration.zero,
    clock: () => now,
  );

  /// Lets the client react: timers of zero and the socket streams.
  Future<void> settle() async {
    for (var i = 0; i < 10; i++) {
      await Future<void>.delayed(Duration.zero);
    }
  }

  setUp(() {
    sockets = FakeSockets();
    tokens = ['access-1'];
    refreshes = 0;
  });

  test('the address follows the API: https → wss, http → ws', () {
    expect(
      realtimeUri('https://api.staging.sfa.octomatica.io').toString(),
      'wss://api.staging.sfa.octomatica.io/api/mobile/v1/realtime',
    );
    expect(
      realtimeUri('http://localhost:3000/').toString(),
      'ws://localhost:3000/api/mobile/v1/realtime',
    );
  });

  test('auth goes first; ready, events, pong and an unknown type', () async {
    final client = realtime();
    addTearDown(client.dispose);
    final readies = <void>[];
    final events = [];
    client.readies.listen(readies.add);
    client.events.listen(events.add);
    client.start();
    await settle();
    expect(client.state, RealtimeState.connecting);
    expect(sockets.current.sent, [
      {'type': 'auth', 'token': 'access-1', 'project_id': projectId},
    ]);

    sockets.ready();
    sockets.current
      ..push({'type': 'pong'})
      ..push({'type': 'typing.started', 'chat_id': 'x'})
      ..push({
        'type': 'message.created',
        'chat_id': teamChat,
        'message_id': 'm',
        'seq': 3,
        'author_id': supervisorId,
      });
    await settle();
    expect(client.state, RealtimeState.ready);
    expect(readies, hasLength(1));
    expect(events.single, isA<MessageCreatedEvent>());
    expect((events.single as MessageCreatedEvent).seq, 3);
  });

  test(
    '4401: a new token and at once again; a second 4401 waits as a drop',
    () async {
      final client = realtime();
      addTearDown(client.dispose);
      client.start();
      await settle();
      sockets.ready();
      await settle();
      await sockets.current.closeWith(4401);
      await settle();
      expect(refreshes, 1);
      expect(sockets.opened, hasLength(2));
      expect(sockets.current.sent.single['token'], 'access-2');

      // Refused again right away: no second refresh in a row.
      await sockets.current.closeWith(4401);
      await settle();
      expect(refreshes, 1);
      expect(sockets.opened, hasLength(3));
    },
  );

  test('1012 and a dropped network connect again', () async {
    final client = realtime();
    addTearDown(client.dispose);
    final states = <RealtimeState>[];
    client.states.listen(states.add);
    client.start();
    await settle();
    sockets.ready();
    await settle();
    await sockets.current.closeWith(1012);
    await settle();
    expect(sockets.opened, hasLength(2));

    // No network: the connection cannot open, the client keeps trying.
    sockets.failing = true;
    await sockets.current.closeWith(null);
    await settle();
    expect(states, contains(RealtimeState.offline));
    expect(sockets.opened.length, greaterThan(3));
    sockets.failing = false;
    await settle();
    sockets.ready();
    await settle();
    expect(client.state, RealtimeState.ready);
  });

  for (final code in [4403, 4404, 4400, 1009]) {
    test('$code: stops until started again', () async {
      final client = realtime();
      addTearDown(client.dispose);
      client.start();
      await settle();
      sockets.ready();
      await settle();
      await sockets.current.closeWith(code);
      await settle();
      expect(client.state, RealtimeState.stopped);
      expect(sockets.opened, hasLength(1));

      // Back in the foreground, after a sync.
      client.start();
      await settle();
      expect(sockets.opened, hasLength(2));
    });
  }

  test('a new auth before the token expires keeps the connection', () async {
    final client = realtime();
    addTearDown(client.dispose);
    client.start();
    await settle();
    tokens.add('access-2');
    // Expires in 20 s: renewed now.
    sockets.ready(expiresAt: now.add(ChatRealtime.renewBefore));
    await settle();
    expect(sockets.opened, hasLength(1));
    expect(sockets.current.sent.map((f) => f['token']), [
      'access-1',
      'access-2',
    ]);
  });

  test('the phone\'s clock ahead: the cached token is not sent again, a new '
      'pair is; a renewal\'s ready is not a new connection', () async {
    final client = realtime();
    addTearDown(client.dispose);
    final readies = <void>[];
    client.readies.listen(readies.add);
    client.start();
    await settle();
    // By the phone's clock the token is about to expire, the cache still holds it.
    sockets.ready(expiresAt: now.add(const Duration(seconds: 5)));
    await settle();
    expect(refreshes, 1);
    expect(sockets.current.sent.map((f) => f['token']), [
      'access-1',
      'access-2',
    ]);

    sockets.ready(expiresAt: now.add(const Duration(minutes: 15)));
    await settle();
    expect(readies, hasLength(1));
    expect(sockets.opened, hasLength(1));
  });

  test('stop closes without a reconnect; an ended session stops', () async {
    final client = realtime();
    addTearDown(client.dispose);
    client.start();
    await settle();
    sockets.ready();
    await settle();
    await client.stop();
    await settle();
    expect(client.state, RealtimeState.idle);
    expect(sockets.current.closed, isTrue);
    expect(sockets.opened, hasLength(1));

    final ended = realtime(
      token: () => Future.error(const SessionExpiredException()),
    );
    addTearDown(ended.dispose);
    ended.start();
    await settle();
    expect(ended.state, RealtimeState.stopped);
    expect(sockets.opened, hasLength(1));
  });

  test('the delay between attempts grows to 30 s', () {
    expect(
      [for (var i = 0; i < 7; i++) reconnectDelay(i).inSeconds],
      [1, 2, 4, 8, 16, 30, 30],
    );
  });
}
