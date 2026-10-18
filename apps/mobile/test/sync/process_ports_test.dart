import 'dart:async';
import 'dart:isolate';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/sync/process_ports.dart';

import '../helpers/fake_ports.dart';

void main() {
  late FakePorts ports;
  const fast = Duration(milliseconds: 100);

  setUp(() => ports = FakePorts());

  test('a call reaches the service and gets its answer', () async {
    final service = (await PortService.start(
      ports,
      'svc',
      (request) async => 'got $request',
    ))!;

    expect(await callPort(ports, 'svc', 'upload'), 'got upload');
    service.stop();
    expect(ports.names, isEmpty);
    expect(await callPort(ports, 'svc', 'upload'), isA<PortUnavailable>());
  });

  test('a name left by a dead isolate is forgotten and can be taken', () async {
    ports.leaveDead('svc');

    expect(
      await callPort(ports, 'svc', 'upload', ackTimeout: fast),
      isA<PortUnavailable>(),
    );
    expect(ports.names, isEmpty);

    ports.leaveDead('svc');
    final service = await PortService.start(
      ports,
      'svc',
      (_) async => 'new',
      ackTimeout: fast,
    );
    expect(service, isNotNull);
    expect(await callPort(ports, 'svc', null), 'new');
    service!.stop();
  });

  test('a live service keeps its name', () async {
    final first = (await PortService.start(ports, 'svc', (_) async => 1))!;

    expect(await PortService.start(ports, 'svc', (_) async => 2), isNull);
    expect(await callPort(ports, 'svc', null), 1);
    first.stop();
  });

  test('a slow answer times out without dropping the name', () async {
    final never = Completer<Object?>();
    final service = (await PortService.start(
      ports,
      'svc',
      (_) => never.future,
    ))!;

    expect(
      await callPort(ports, 'svc', null, resultTimeout: fast),
      isA<PortTimeout>(),
    );
    expect(ports.names, contains('svc'));
    service.stop();
  });

  test('stop leaves a name another service took', () async {
    final service = (await PortService.start(ports, 'svc', (_) async => 1))!;
    ports.names.remove('svc');
    final other = (await PortService.start(ports, 'svc', (_) async => 2))!;

    service.stop();

    expect(await callPort(ports, 'svc', null), 2);
    other.stop();
  });

  test('a failing handler answers null', () async {
    final service = (await PortService.start(
      ports,
      'svc',
      (_) async => throw StateError('boom'),
    ))!;
    expect(await callPort(ports, 'svc', null), isNull);
    service.stop();
  });

  test('a malformed message is ignored', () async {
    final service = (await PortService.start(ports, 'svc', (_) async => 1))!;
    ports.lookup('svc')!.send('noise');
    expect(await callPort(ports, 'svc', null), 1);
    service.stop();
  });

  group('SessionLock (ADR-0022 p. 3)', () {
    test('two isolates never hold it at once; the second waits', () async {
      // Two locks over the same names stand for the app's and the background isolate.
      final app = SessionLock(ports, recheck: fast);
      final background = SessionLock(ports, recheck: fast);
      final events = <String>[];
      final release = Completer<void>();

      final first = background.run(() async {
        events.add('background in');
        await release.future;
        events.add('background out');
      });
      await pumpEventQueue();
      final second = app.run(() async => events.add('app'));
      await pumpEventQueue();
      expect(events, ['background in']);

      release.complete();
      await Future.wait([first, second]);
      expect(events, ['background in', 'background out', 'app']);
      expect(ports.names, isEmpty);
    });

    test('a lock left by a dead isolate does not block', () async {
      ports.leaveDead('io.octomatica.sfa.sync.lock');
      final lock = SessionLock(ports, ackTimeout: fast);

      expect(await lock.run(() async => 'ran'), 'ran');
    });

    test('the lock is released when the body throws', () async {
      final lock = SessionLock(ports);

      await expectLater(
        lock.run<void>(() async => throw StateError('boom')),
        throwsStateError,
      );
      expect(ports.names, isEmpty);
      expect(await lock.run(() async => 1), 1);
    });

    test(
      'reentrant: a run inside a run of the same isolate goes at once',
      () async {
        final lock = SessionLock(ports);

        expect(await lock.run(() => lock.run(() async => 'inner')), 'inner');
        expect(ports.names, isEmpty);
      },
    );

    test('the default ack timeout does not take a busy holder for dead', () {
      expect(SessionLock(ports).ackTimeout, const Duration(seconds: 15));
    });

    test(
      'a real isolate holds it through the process names; this one waits',
      () async {
        const name = 'io.octomatica.sfa.test.lock';
        final lock = SessionLock(const IsolatePortRegistry(), name: name);
        final fromHolder = ReceivePort();
        final messages = StreamIterator(fromHolder);
        final holder = await Isolate.spawn(_holdLock, [
          fromHolder.sendPort,
          name,
        ]);
        expect(await messages.moveNext(), isTrue);
        final release = messages.current as SendPort;
        expect(await messages.moveNext(), isTrue);
        expect(messages.current, 'in');

        var ran = false;
        final mine = lock.run(() async => ran = true);
        await Future<void>.delayed(const Duration(milliseconds: 300));
        expect(ran, isFalse);

        release.send('release');
        await mine;
        expect(ran, isTrue);
        await messages.cancel();
        fromHolder.close();
        holder.kill();
      },
    );

    test('a waiter rechecks a holder that takes long', () async {
      final lock = SessionLock(ports, recheck: fast);
      final release = Completer<void>();
      final first = lock.run(() => release.future);
      await pumpEventQueue();

      var ran = false;
      final second = lock.run(() async => ran = true);
      await Future<void>.delayed(fast * 3);
      expect(ran, isFalse);
      release.complete();
      await Future.wait([first, second]);
      expect(ran, isTrue);
    });
  });
}

/// Another isolate of the process: takes the lock and holds it until told to release.
Future<void> _holdLock(List<Object> args) async {
  final out = args[0] as SendPort;
  final release = ReceivePort();
  out.send(release.sendPort);
  await SessionLock(const IsolatePortRegistry(), name: args[1] as String).run(
    () async {
      out.send('in');
      await release.first;
    },
  );
}
