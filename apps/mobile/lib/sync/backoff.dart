import 'dart:math';

/// Delays of repeated attempts (RFC-1 «Ошибки, повторы и триггеры»): 5 s → 30 s → 2 min → 10 min →
/// 30 min (ceiling), with ±20 % jitter so that devices of one project do not retry together
/// (ADR-0021 p. 3).
class Backoff {
  Backoff([Random? random]) : _random = random ?? Random();

  static const steps = [
    Duration(seconds: 5),
    Duration(seconds: 30),
    Duration(minutes: 2),
    Duration(minutes: 10),
    Duration(minutes: 30),
  ];

  static const jitter = 0.2;

  final Random _random;

  /// Delay after the [failures]-th failure in a row (1 for the first one).
  Duration after(int failures) {
    final base = steps[min(max(failures, 1), steps.length) - 1];
    final factor = 1 + jitter * (_random.nextDouble() * 2 - 1);
    return base * factor;
  }
}
