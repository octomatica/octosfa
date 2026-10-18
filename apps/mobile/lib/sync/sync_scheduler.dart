import 'dart:async';

import 'package:flutter/widgets.dart';

import '../background/background_tasks.dart';
import 'process_ports.dart';

/// Starts a sync session: `SyncService.sync`.
typedef SyncRunner = Future<void> Function({bool upOnly, bool manual});

/// Foreground triggers of the sync (RFC-1 «Когда запускается синхронизация»): start and return to
/// the app, every 15 minutes while it is open, a finished visit (only up), pull to refresh.
///
/// With [BackgroundHooks] (ADR-0022): going to the background with something to send schedules the
/// upload task of the OS, and while the scheduler runs, a background task finds the app's isolate
/// on [appSyncPort] and has it send the outbox.
///
/// The periodic timer runs only while the app is in the foreground. There is no network check: a
/// session without network ends after one failed request (ADR-0021 p. 3).
class SyncScheduler with WidgetsBindingObserver {
  SyncScheduler(
    this._sync, {
    this.period = const Duration(minutes: 15),
    this.background,
  });

  final SyncRunner _sync;
  final Duration period;
  final BackgroundHooks? background;
  Timer? _timer;
  bool _started = false;
  Future<PortService?>? _port;

  /// Starts the triggers for a signed-in user and syncs right away.
  void start() {
    if (_started) return;
    _started = true;
    WidgetsBinding.instance.addObserver(this);
    final hooks = background;
    if (hooks != null) {
      _port = PortService.start(hooks.ports, appSyncPort, (_) async {
        await _sync(upOnly: true);
        return hooks.settled();
      });
    }
    _resume();
  }

  void stop() {
    if (!_started) return;
    _started = false;
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    _timer = null;
    final port = _port;
    _port = null;
    unawaited(port?.then((p) => p?.stop()));
  }

  /// Pull to refresh: every queued entry, whatever its retry time.
  Future<void> manual() => _sync(manual: true);

  /// A visit was finished: send it now, without pulling.
  Future<void> visitCompleted() => _sync(upOnly: true);

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (!_started) return;
    switch (state) {
      case AppLifecycleState.resumed:
        _resume();
      case AppLifecycleState.paused || AppLifecycleState.hidden:
        _timer?.cancel();
        _timer = null;
        unawaited(_scheduleUpload());
      case AppLifecycleState.inactive || AppLifecycleState.detached:
        break;
    }
  }

  /// Leaves the upload to the OS if something is waiting (ADR-0022 p. 2).
  Future<void> _scheduleUpload() async {
    final hooks = background;
    if (hooks == null) return;
    try {
      if (!await hooks.settled()) await hooks.tasks.scheduleUpload();
    } catch (error, stack) {
      hooks.onError?.call(error, stack);
    }
  }

  void _resume() {
    unawaited(_sync());
    _timer?.cancel();
    _timer = Timer.periodic(period, (_) => unawaited(_sync()));
  }
}

/// What the scheduler needs for the background tasks of the OS (ADR-0022).
class BackgroundHooks {
  const BackgroundHooks({
    required this.tasks,
    required this.settled,
    this.ports = const IsolatePortRegistry(),
    this.onError,
  });

  final BackgroundTasks tasks;

  /// Nothing is left to send: `SyncService.uploadSettled`.
  final Future<bool> Function() settled;
  final PortRegistry ports;
  final void Function(Object error, StackTrace stack)? onError;
}
