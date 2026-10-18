import 'dart:async';

import 'package:flutter/widgets.dart';

/// Starts a sync session: `SyncService.sync`.
typedef SyncRunner = Future<void> Function({bool upOnly, bool manual});

/// Foreground triggers of the sync (RFC-1 «Когда запускается синхронизация»): start and return to
/// the app, every 15 minutes while it is open, a finished visit (only up), pull to refresh.
/// Background tasks of the OS are task 1.10.
///
/// The periodic timer runs only while the app is in the foreground. There is no network check: a
/// session without network ends after one failed request (ADR-0021 p. 3).
class SyncScheduler with WidgetsBindingObserver {
  SyncScheduler(this._sync, {this.period = const Duration(minutes: 15)});

  final SyncRunner _sync;
  final Duration period;
  Timer? _timer;
  bool _started = false;

  /// Starts the triggers for a signed-in user and syncs right away.
  void start() {
    if (_started) return;
    _started = true;
    WidgetsBinding.instance.addObserver(this);
    _resume();
  }

  void stop() {
    if (!_started) return;
    _started = false;
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    _timer = null;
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
      case AppLifecycleState.inactive || AppLifecycleState.detached:
        break;
    }
  }

  void _resume() {
    unawaited(_sync());
    _timer?.cancel();
    _timer = Timer.periodic(period, (_) => unawaited(_sync()));
  }
}
