import 'dart:async';
import 'dart:isolate';
import 'dart:ui' show IsolateNameServer;

/// Names of ports shared by the isolates of the app process (ADR-0022 p. 3): the app's isolate and
/// the isolate of a background task of the OS.
abstract interface class PortRegistry {
  /// Registers [port] under [name]; false if the name is taken. Atomic across isolates.
  bool register(SendPort port, String name);
  SendPort? lookup(String name);
  void remove(String name);
}

/// The process-wide [IsolateNameServer].
class IsolatePortRegistry implements PortRegistry {
  const IsolatePortRegistry();

  @override
  bool register(SendPort port, String name) =>
      IsolateNameServer.registerPortWithName(port, name);

  @override
  SendPort? lookup(String name) => IsolateNameServer.lookupPortByName(name);

  @override
  void remove(String name) => IsolateNameServer.removePortNameMapping(name);
}

const _ack = 'ack';

/// A named service of one isolate that other isolates of the process call. Every call is
/// acknowledged at once, so a caller tells a live service from a name left behind by an isolate
/// that died (the registry does not forget names by itself).
class PortService {
  PortService._(this._registry, this.name, this._port, this._handler) {
    _port.listen(_onMessage);
  }

  /// Registers [handler] under [name]; null if a live service already holds the name. A name
  /// left by a dead isolate is taken over.
  static Future<PortService?> start(
    PortRegistry registry,
    String name,
    Future<Object?> Function(Object? request) handler, {
    Duration ackTimeout = defaultAckTimeout,
  }) async {
    while (true) {
      final port = ReceivePort();
      if (registry.register(port.sendPort, name)) {
        return PortService._(registry, name, port, handler);
      }
      port.close();
      final answer = await callPort(
        registry,
        name,
        null,
        ackTimeout: ackTimeout,
        probe: true,
      );
      if (answer is! PortUnavailable) return null;
    }
  }

  static const defaultAckTimeout = Duration(seconds: 2);

  final PortRegistry _registry;
  final String name;
  final ReceivePort _port;
  final Future<Object?> Function(Object? request) _handler;
  bool _closed = false;

  Future<void> _onMessage(Object? message) async {
    if (message is! List || message.length != 3 || message[0] is! SendPort) {
      return;
    }
    final reply = message[0] as SendPort;
    reply.send(_ack);
    if (message[2] == true) return; // A probe: only the acknowledgement.
    Object? answer;
    try {
      answer = await _handler(message[1]);
    } catch (_) {
      // The caller sees no answer of its type; the handler reports its own errors.
    }
    reply.send([answer]);
  }

  /// Unregisters the service; calls in flight still get their answer.
  void stop() {
    if (_closed) return;
    _closed = true;
    if (_registry.lookup(name) == _port.sendPort) _registry.remove(name);
    _port.close();
  }
}

/// [callPort] found no live service under the name.
final class PortUnavailable {
  const PortUnavailable();
}

/// [callPort] got an acknowledgement but no answer within its time.
final class PortTimeout {
  const PortTimeout();
}

/// Calls the [PortService] registered as [name] with [request]. Returns the handler's answer,
/// [PortUnavailable] if there is no live service (a dead one's name is removed), or [PortTimeout]
/// if the answer did not come within [resultTimeout].
Future<Object?> callPort(
  PortRegistry registry,
  String name,
  Object? request, {
  Duration ackTimeout = PortService.defaultAckTimeout,
  Duration resultTimeout = const Duration(minutes: 9),
  bool probe = false,
}) async {
  final target = registry.lookup(name);
  if (target == null) return const PortUnavailable();
  final reply = ReceivePort();
  final messages = StreamIterator(reply);
  try {
    target.send([reply.sendPort, request, probe]);
    final acked = await messages.moveNext().timeout(
      ackTimeout,
      onTimeout: () => false,
    );
    if (!acked || messages.current != _ack) {
      // Dead isolate: forget its name, unless a new service took it meanwhile.
      if (registry.lookup(name) == target) registry.remove(name);
      return const PortUnavailable();
    }
    if (probe) return null;
    final answered = await messages.moveNext().timeout(
      resultTimeout,
      onTimeout: () => false,
    );
    if (!answered) return const PortTimeout();
    return (messages.current as List).single;
  } finally {
    await messages.cancel();
    reply.close();
  }
}

/// One sync session at a time in the whole process (ADR-0022 p. 3): the app's isolate and a
/// background task take the same lock, so two refreshes of one token never run side by side.
/// Reentrant: code that already runs under the lock (a refresh inside a session) runs at once.
class SessionLock {
  SessionLock(
    this._registry, {
    this.name = 'io.octomatica.sfa.sync.lock',
    this.ackTimeout = const Duration(seconds: 15),
    this.recheck = const Duration(seconds: 30),
  });

  final PortRegistry _registry;
  final String name;

  /// How long a holder may take to acknowledge before it counts as dead. Long: a busy main
  /// thread of a budget phone must not pass for a dead holder, that would be two sessions.
  final Duration ackTimeout;

  /// How long a waiter waits before it checks that the holder is still alive.
  final Duration recheck;

  /// Runs [body] holding the lock; waits while another isolate holds it. Whatever [body] starts
  /// in its zone counts as holding it too, so nothing started there may outlive [body].
  Future<T> run<T>(Future<T> Function() body) async {
    final held = _Held(name);
    if (Zone.current[held] == true) return body();
    final released = Completer<void>();
    while (true) {
      final service = await PortService.start(
        _registry,
        name,
        (_) => released.future,
        ackTimeout: ackTimeout,
      );
      if (service != null) {
        try {
          return await runZoned(body, zoneValues: {held: true});
        } finally {
          released.complete();
          service.stop();
        }
      }
      // Wait for the holder to finish; whatever the answer, try again.
      await callPort(
        _registry,
        name,
        null,
        ackTimeout: ackTimeout,
        resultTimeout: recheck,
      );
    }
  }
}

/// Zone key: this isolate holds the lock [name].
final class _Held {
  const _Held(this.name);

  final String name;

  @override
  bool operator ==(Object other) => other is _Held && other.name == name;

  @override
  int get hashCode => name.hashCode;
}
