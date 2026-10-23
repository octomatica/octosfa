import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import 'octopus_atlas.dart';
import 'octopus_sim.dart';

/// Draws [OctopusSim]: digits with one `drawRawAtlas`, dots with `drawRawPoints` in buckets of
/// equal opacity (a call per particle would be too slow for a cheap phone).
class OctopusPainter extends CustomPainter {
  OctopusPainter({
    required this.sim,
    required this.atlas,
    required this.ink,
    required this.accent,
    required Listenable repaint,
  }) : super(repaint: Listenable.merge([repaint, atlas]));

  final OctopusSim sim;
  final ValueListenable<OctopusAtlas?> atlas;
  final Color ink;
  final Color accent;

  static const int _buckets = 24;
  static const int _accentBuckets = 8;

  final List<Float32List> _inkX = [];
  final List<Float32List> _accX = [];
  final Int32List _inkN = Int32List(_buckets);
  final Int32List _accN = Int32List(_accentBuckets);
  Float32List _transforms = Float32List(0);
  Float32List _rects = Float32List(0);
  Int32List _colors = Int32List(0);
  final Paint _paint = Paint()
    ..strokeCap = StrokeCap.square
    ..isAntiAlias = false;

  void _ensure(int n) {
    if (_inkX.isNotEmpty && _inkX[0].length >= n * 2) return;
    _inkX
      ..clear()
      ..addAll(List.generate(_buckets, (_) => Float32List(n * 2)));
    _accX
      ..clear()
      ..addAll(List.generate(_accentBuckets, (_) => Float32List(n * 2)));
    final g = sim.glyphCount * 2;
    _transforms = Float32List(g * 4);
    _rects = Float32List(g * 4);
    _colors = Int32List(g);
  }

  @override
  void paint(Canvas canvas, Size size) {
    final particles = sim.particles;
    _ensure(particles.length);
    sim.prepareFrame();
    _inkN.fillRange(0, _buckets, 0);
    _accN.fillRange(0, _accentBuckets, 0);
    for (final p in particles) {
      if (p.kind == kindPupil) continue;
      if (p.glyph && p.ds >= 3) continue;
      final b = min(_buckets - 1, (p.da * _buckets).floor());
      if (b < 0) continue;
      final n = _inkN[b]++;
      _inkX[b][n * 2] = p.x;
      _inkX[b][n * 2 + 1] = p.y;
      if (p.flash > 0.08) {
        final ab = min(
          _accentBuckets - 1,
          (min(1.0, p.flash) * _accentBuckets).floor(),
        );
        final an = _accN[ab]++;
        _accX[ab][an * 2] = p.x;
        _accX[ab][an * 2 + 1] = p.y;
      }
    }
    _paint.strokeWidth = 1.6;
    for (var b = 0; b < _buckets; b++) {
      final n = _inkN[b];
      if (n == 0) continue;
      _paint.color = ink.withValues(alpha: (b + 0.5) / _buckets);
      canvas.drawRawPoints(
        ui.PointMode.points,
        Float32List.sublistView(_inkX[b], 0, n * 2),
        _paint,
      );
    }
    _paint.strokeWidth = 1.8;
    for (var b = 0; b < _accentBuckets; b++) {
      final n = _accN[b];
      if (n == 0) continue;
      _paint.color = accent.withValues(alpha: (b + 0.5) / _accentBuckets);
      canvas.drawRawPoints(
        ui.PointMode.points,
        Float32List.sublistView(_accX[b], 0, n * 2),
        _paint,
      );
    }
    _paintGlyphs(canvas);

    final pa = sim.pupilAlpha;
    if (pa > 0.01) {
      _paint
        ..strokeWidth = 1.7
        ..color = ink.withValues(alpha: 0.95 * pa);
      final pupils = sim.pupils;
      final pts = Float32List(pupils.length * 2);
      for (var i = 0; i < pupils.length; i++) {
        pts[i * 2] = pupils[i].x;
        pts[i * 2 + 1] = pupils[i].y;
      }
      canvas.drawRawPoints(ui.PointMode.points, pts, _paint);
    }
  }

  void _paintGlyphs(Canvas canvas) {
    final a = atlas.value;
    if (a == null) return;
    final inkRgb = ink.toARGB32() & 0xFFFFFF;
    final accRgb = accent.toARGB32() & 0xFFFFFF;
    final inv = 1 / a.scale;
    var n = 0;
    void add(OctopusParticle p, int sz, double alpha, int rgb) {
      final (w, h) = OctopusAtlas.cellSize(sz);
      final r = a.rect(p.bit, sz);
      _transforms[n * 4] = inv;
      _transforms[n * 4 + 1] = 0;
      _transforms[n * 4 + 2] = p.x - w / 2;
      _transforms[n * 4 + 3] = p.y - h / 2;
      _rects[n * 4] = r.left;
      _rects[n * 4 + 1] = r.top;
      _rects[n * 4 + 2] = r.right;
      _rects[n * 4 + 3] = r.bottom;
      _colors[n] = ((alpha.clamp(0.0, 1.0) * 255).round() << 24) | rgb;
      n++;
    }

    for (final p in sim.glyphs) {
      if (p.ds < 3) continue;
      final sz = p.ds.round().clamp(glyphMin, glyphMax);
      add(p, sz, p.da, inkRgb);
      if (p.flash > 0.05) add(p, sz, min(1.0, p.flash), accRgb);
    }
    if (n == 0) return;
    canvas.drawRawAtlas(
      a.image,
      Float32List.sublistView(_transforms, 0, n * 4),
      Float32List.sublistView(_rects, 0, n * 4),
      Int32List.sublistView(_colors, 0, n),
      ui.BlendMode.modulate,
      null,
      _paint..color = const Color(0xFFFFFFFF),
    );
  }

  @override
  bool shouldRepaint(OctopusPainter old) =>
      old.sim != sim || old.ink != ink || old.accent != accent;
}
