import 'dart:isolate';

import 'package:sfa/sync/process_ports.dart';

/// [PortRegistry] of one test: the names of the process, without the engine.
class FakePorts implements PortRegistry {
  final Map<String, SendPort> names = {};

  @override
  bool register(SendPort port, String name) {
    if (names.containsKey(name)) return false;
    names[name] = port;
    return true;
  }

  @override
  SendPort? lookup(String name) => names[name];

  @override
  void remove(String name) => names.remove(name);

  /// A name left by an isolate that died: its port answers nothing.
  void leaveDead(String name) {
    final port = ReceivePort()..close();
    names[name] = port.sendPort;
  }
}
