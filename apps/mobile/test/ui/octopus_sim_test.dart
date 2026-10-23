import 'dart:math';
import 'dart:ui' show Size;

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/ui/octopus/octopus_sim.dart';

OctopusSim phone({
  int maxParticles = 100000,
  bool reduced = false,
  bool autoTap = false,
  int seed = 1,
}) => OctopusSim(
  size: const Size(390, 340),
  maxParticles: maxParticles,
  minScale: 0.6,
  reducedMotion: reduced,
  autoTap: autoTap,
  random: Random(seed),
);

void run(OctopusSim sim, double seconds) {
  for (var i = 0; i < seconds * 60; i++) {
    sim.step(1 / 60);
  }
}

void main() {
  test(
    'the website sizes: ~7 570 particles on a laptop, ~1 780 on a phone',
    () {
      final laptop = OctopusSim(
        size: const Size(1440, 900),
        maxParticles: 100000,
      );
      expect(laptop.particleCount, inInclusiveRange(6800, 8300));
      final tall = OctopusSim(size: const Size(390, 844), maxParticles: 100000);
      expect(tall.particleCount, inInclusiveRange(1600, 2000));
    },
  );

  test('maxParticles thins the fill, not the digits', () {
    final full = phone();
    final cheap = phone(maxParticles: full.particleCount ~/ 2);
    expect(cheap.particleCount, lessThanOrEqualTo(full.particleCount ~/ 2));
    expect(cheap.density, lessThan(1));
    expect(cheap.glyphCount, full.glyphCount);
  });

  test('the same seed builds the same octopus', () {
    final a = phone(), b = phone();
    expect(a.particleCount, b.particleCount);
    expect(a.particles.first.x, b.particles.first.x);
  });

  test('a day of frames leaves every number finite', () {
    final sim = phone();
    sim.pointerMove(200, 150, const Duration(milliseconds: 1000));
    run(sim, 30);
    for (final p in sim.particles) {
      expect(p.x.isFinite && p.y.isFinite, isTrue);
    }
    expect(sim.bodyX.isFinite && sim.bodyY.isFinite, isTrue);
  });

  test('a tap sends a swarm of digits and a wave', () {
    final sim = phone();
    run(sim, 4);
    final waves = sim.waveCount;
    sim.pointerDown(200, 200);
    sim.step(1 / 60);
    expect(sim.droneCount, 32);
    expect(sim.waveCount, greaterThan(waves));
  });

  test('taps closer than 0.6 s apart are one tap', () {
    final sim = phone();
    run(sim, 4);
    sim.pointerDown(200, 200);
    sim.step(1 / 60);
    final first = sim.waveCount;
    sim.pointerDown(100, 100);
    expect(sim.waveCount, first);
  });

  test('a finger nearby: it notices, reaches with a tentacle, and swims on after idleForget', () {
    final sim = phone();
    run(sim, 5); // past the intro
    var t = 5000;
    for (var i = 0; i < 90; i++) {
      sim.pointerMove(
        sim.bodyX + 80,
        sim.bodyY + 70,
        Duration(milliseconds: t),
      );
      sim.step(1 / 60);
      t += 16;
    }
    expect(sim.curious, isTrue);
    expect(sim.reachingArm, greaterThanOrEqualTo(0));
    sim.pointerUp();
    run(sim, sim.config.idleForget + 0.5);
    expect(sim.curious, isFalse);
  });

  test('the eyes look at the finger', () {
    final sim = phone();
    run(sim, 5);
    sim.pointerMove(0, sim.eyeY, const Duration(seconds: 6));
    run(sim, 1);
    expect(sim.gazeX, lessThan(0));
  });

  test('reduced motion: a still pose, taps do nothing', () {
    final sim = phone(reduced: true);
    final x = sim.particles.first.x;
    sim.pointerDown(100, 100);
    expect(sim.droneCount, 0);
    expect(sim.particles.first.x, x);
    expect(sim.particles.every((p) => p.x.isFinite), isTrue);
  });

  test('resize keeps the octopus and rebuilds for the new size', () {
    final sim = phone();
    run(sim, 2);
    sim.resize(const Size(390, 600));
    expect(sim.height, 600);
    expect(sim.particles.every((p) => p.x.isFinite), isTrue);
    sim.resize(const Size(390.2, 600.3)); // under a pixel: nothing to do
    expect(sim.height, 600);
  });

  test('it taps on its own now and then, and not when told not to', () {
    for (final auto in [true, false]) {
      final sim = phone(autoTap: auto);
      var swarmed = false;
      for (var i = 0; i < 60 * 30; i++) {
        sim.step(1 / 60);
        if (sim.droneCount > 0) swarmed = true;
      }
      expect(swarmed, auto);
    }
  });
}
