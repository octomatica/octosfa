import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/ui/octopus/octopus_atlas.dart';
import 'package:sfa/ui/octopus/octopus_painter.dart';
import 'package:sfa/ui/octopus/octopus_sim.dart';
import 'package:sfa/ui/tokens/tokens.dart';

void main() {
  testWidgets('paints dots, digits and pupils through the atlas', (
    tester,
  ) async {
    final atlas = await tester.runAsync(() => OctopusAtlas.create(2));
    addTearDown(atlas!.dispose);
    final sim = OctopusSim(
      size: const Size(390, 340),
      minScale: 0.6,
      autoTap: false,
    );
    for (var i = 0; i < 300; i++) {
      sim.step(1 / 60);
    }
    sim.pointerDown(150, 150);
    sim.step(1 / 60);
    for (final withAtlas in [false, true]) {
      await tester.pumpWidget(
        Directionality(
          textDirection: TextDirection.ltr,
          child: CustomPaint(
            size: const Size(390, 340),
            painter: OctopusPainter(
              sim: sim,
              atlas: ValueNotifier(withAtlas ? atlas : null),
              ink: SfaColors.light.textPrimary,
              accent: SfaColors.light.accent,
              repaint: ValueNotifier(0),
            ),
          ),
        ),
      );
      expect(tester.takeException(), isNull);
    }
  });

  test('every digit has its own rectangle on the atlas', () async {
    final atlas = await OctopusAtlas.create(1);
    addTearDown(atlas.dispose);
    final seen = <Rect>{};
    for (var bit = 0; bit < 2; bit++) {
      for (var sz = glyphMin; sz <= glyphMax; sz++) {
        final r = atlas.rect(bit, sz);
        expect(seen.add(r), isTrue);
        expect(r.right, lessThanOrEqualTo(atlas.image.width));
        expect(r.bottom, lessThanOrEqualTo(atlas.image.height));
      }
    }
  });
}
