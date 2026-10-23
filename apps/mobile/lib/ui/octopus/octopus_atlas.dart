import 'dart:ui' as ui;

import 'package:flutter/painting.dart';

import 'octopus_sim.dart';

/// White digits 0 and 1 of every size on one image, drawn once: the painter tints them per digit
/// with `drawRawAtlas` instead of laying out text every frame.
class OctopusAtlas {
  OctopusAtlas._(this.image, this.scale);

  /// Logical size of the biggest cell.
  static const double cellW = 11, cellH = 16;
  static const int _sizes = glyphMax - glyphMin + 1;

  final ui.Image image;

  /// Pixels per logical unit of [image].
  final double scale;

  static Future<OctopusAtlas> create(double scale) async {
    final recorder = ui.PictureRecorder();
    final canvas = ui.Canvas(recorder);
    canvas.scale(scale);
    for (var bit = 0; bit < 2; bit++) {
      for (var sz = glyphMin; sz <= glyphMax; sz++) {
        final (w, h) = _cell(sz);
        final painter = TextPainter(
          text: TextSpan(
            text: '$bit',
            style: TextStyle(
              fontFamily: 'monospace',
              fontWeight: FontWeight.w700,
              fontSize: sz.toDouble(),
              color: const Color(0xFFFFFFFF),
            ),
          ),
          textDirection: TextDirection.ltr,
        )..layout();
        final left = _column(bit, sz) * cellW;
        painter.paint(
          canvas,
          Offset(
            left + (w - painter.width) / 2,
            (h - painter.height) / 2 + sz * 0.05,
          ),
        );
        painter.dispose();
      }
    }
    final picture = recorder.endRecording();
    final image = await picture.toImage(
      (2 * _sizes * cellW * scale).ceil(),
      (cellH * scale).ceil(),
    );
    picture.dispose();
    return OctopusAtlas._(image, scale);
  }

  static int _column(int bit, int sz) => bit * _sizes + (sz - glyphMin);

  static (double, double) _cell(int sz) =>
      ((sz * 0.7).ceilToDouble() + 2, (sz * 1.1).ceilToDouble() + 2);

  /// Logical size of the digit [sz].
  static (double, double) cellSize(int sz) => _cell(sz);

  /// The digit's rectangle on [image], in pixels.
  ui.Rect rect(int bit, int sz) {
    final (w, h) = _cell(sz);
    final left = _column(bit, sz) * cellW * scale;
    return ui.Rect.fromLTWH(left, 0, w * scale, h * scale);
  }

  void dispose() => image.dispose();
}
