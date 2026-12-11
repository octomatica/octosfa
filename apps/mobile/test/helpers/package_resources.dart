import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/package_resources.dart';
import 'package:sfa/features/orders/order_pdf.dart';
import 'package:sfa/ui/icons/lucide.g.dart';
import 'package:sfa/ui/tokens/tokens.dart';

/// The font family of the Lucide icons in the bundle of this build (ADR-0145 p. 7).
String get lucideFamily =>
    sfaPackage == null ? 'Lucide' : 'packages/$sfaPackage/Lucide';

/// Fonts and assets of OctoSFA resolve in the bundle of the build that runs the tests: the app's
/// own (`test/app/package_resources_test.dart`) and a host's that depends on `sfa` and is built
/// with `SFA_EMBEDDED=true` (`packages/embed_host`).
void packageResourceTests() {
  testWidgets('a Lucide icon is drawn with the Lucide font of the bundle', (
    tester,
  ) async {
    final manifest =
        jsonDecode(await rootBundle.loadString('FontManifest.json')) as List;
    final family = manifest.cast<Map<String, Object?>>().singleWhere(
      (f) => f['family'] == lucideFamily,
      orElse: () => fail('no $lucideFamily in FontManifest.json: $manifest'),
    );
    final asset =
        ((family['fonts']! as List).single as Map)['asset']! as String;
    final font = await rootBundle.load(asset);
    expect(
      sha256.convert(font.buffer.asUint8List()).toString(),
      lucideFontSha256,
    );
    await (FontLoader(lucideFamily)..addFont(Future.value(font))).load();

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Icon(SfaIcons.done),
      ),
    );

    final text = tester.widget<RichText>(find.byType(RichText)).text;
    expect(text.style!.fontFamily, lucideFamily);
    expect(text.toPlainText(), String.fromCharCode(SfaIcons.done.codePoint));
  });

  test('assets loaded in code are in the bundle', () async {
    for (final key in SfaAssets.all) {
      expect(key, startsWith(sfaEmbedded ? 'packages/sfa/assets/' : 'assets/'));
      expect((await rootBundle.load(key)).lengthInBytes, greaterThan(0));
    }
  });

  test('the fonts of the order PDF load', () async {
    final fonts = await OrderPdfFonts.load();
    expect(fonts.regular.fontName, contains('NotoSans'));
    expect(fonts.bold.fontName, contains('NotoSans'));
  });
}
