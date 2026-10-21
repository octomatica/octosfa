import 'package:sfa/device/monotonic_clock.dart';

/// The monotonic clock in tests: time since boot is whatever [now] says; null — no clock.
class FakeMonotonic implements MonotonicClock {
  FakeMonotonic([this.now = const Duration(hours: 5)]);

  Duration? now;

  void advance(Duration by) => now = now! + by;

  /// The phone rebooted [ago]: the clock starts again from zero.
  void reboot({Duration ago = Duration.zero}) => now = ago;

  @override
  Duration? sinceBoot() => now;
}
