import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/sync/backoff.dart';

import '../helpers/sync_harness.dart';

class _EdgeRandom implements Random {
  _EdgeRandom(this.value);

  final double value;

  @override
  double nextDouble() => value;

  @override
  bool nextBool() => false;

  @override
  int nextInt(int max) => 0;
}

void main() {
  test('5 s → 30 s → 2 min → 10 min → 30 min, then the ceiling (RFC-1)', () {
    final backoff = Backoff(MidRandom());
    expect(
      [for (var i = 1; i <= 7; i++) backoff.after(i)],
      const [
        Duration(seconds: 5),
        Duration(seconds: 30),
        Duration(minutes: 2),
        Duration(minutes: 10),
        Duration(minutes: 30),
        Duration(minutes: 30),
        Duration(minutes: 30),
      ],
    );
  });

  test('jitter stays within ±20 %', () {
    expect(Backoff(_EdgeRandom(0)).after(2), const Duration(seconds: 24));
    expect(
      Backoff(_EdgeRandom(0.9999999)).after(2).inMilliseconds,
      closeTo(36000, 1),
    );
    final random = Backoff(Random(7));
    for (var i = 0; i < 100; i++) {
      final d = random.after(5).inSeconds;
      expect(d, inInclusiveRange(1440, 2160));
    }
  });

  test('zero failures counts as the first', () {
    expect(Backoff(MidRandom()).after(0), const Duration(seconds: 5));
  });
}
