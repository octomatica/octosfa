import 'dart:ffi';
import 'dart:io';

/// Time since the phone booted, counting the time it sleeps (ADR-0047 p. 3): the visit duration is
/// measured by it, so that changing the system time does not distort it (RFC-1 «Время»). It starts
/// from zero after a reboot.
abstract interface class MonotonicClock {
  /// Time since boot; null when the platform gives none (the duration is then not sent).
  Duration? sinceBoot();
}

/// [MonotonicClock] of the OS through `clock_gettime`: `CLOCK_BOOTTIME` on Android and Linux,
/// `CLOCK_MONOTONIC_RAW` on iOS and macOS — `mach_continuous_time` in Apple's Libc, a hardware
/// counter that counts sleep and does not follow the system time (ADR-0047 p. 3). No plugin and no
/// native code of our own: libc is in every process. One per isolate ([instance]): the symbols are
/// looked up and the buffer allocated once.
class SystemMonotonicClock implements MonotonicClock {
  SystemMonotonicClock._() : _read = _reader();

  /// The clock of this isolate.
  static final SystemMonotonicClock instance = SystemMonotonicClock._();

  final Duration? Function()? _read;

  @override
  Duration? sinceBoot() => _read?.call();

  static Duration? Function()? _reader() {
    final int clock;
    if (Platform.isAndroid || Platform.isLinux) {
      clock = 7; // CLOCK_BOOTTIME
    } else if (Platform.isIOS || Platform.isMacOS) {
      // CLOCK_MONOTONIC_RAW (<time.h>: 4). Not CLOCK_MONOTONIC (6): Libc counts it as
      // `gettimeofday` minus `kern.boottime`, so it hangs on how the kernel moves the boot time
      // when the system time is set or adjusted.
      clock = 4;
    } else {
      return null;
    }
    try {
      final libc = DynamicLibrary.process();
      final gettime = libc
          .lookupFunction<
            Int32 Function(Int32, Pointer<Long>),
            int Function(int, Pointer<Long>)
          >('clock_gettime');
      final malloc = libc
          .lookupFunction<
            Pointer<Void> Function(IntPtr),
            Pointer<Void> Function(int)
          >('malloc');
      // `struct timespec` is two `long`s; one buffer for the life of the process.
      final timespec = malloc(2 * sizeOf<Long>()).cast<Long>();
      if (timespec == nullptr) return null;
      return () {
        if (gettime(clock, timespec) != 0) return null;
        return Duration(
          microseconds: timespec[0] * 1000000 + timespec[1] ~/ 1000,
        );
      };
    } on Object {
      return null;
    }
  }
}
