import 'dart:convert';
import 'dart:typed_data';

/// The text of an uncompressed PDF of package:pdf (`Document(compress: false)`), the strings in the
/// order they are drawn joined with spaces: what a reader copies out of the document. Fonts are
/// TrueType with Identity-H, each string a hex run of CIDs (`[<0001…>]TJ`) and the font's
/// `/ToUnicode` CMap maps CIDs back to characters (package:pdf names a font `/F<object>`).
String pdfText(Uint8List bytes) {
  final source = latin1.decode(bytes);
  final objects = <int, String>{
    for (final m in RegExp(
      r'(\d+) 0 obj(.*?)endobj',
      dotAll: true,
    ).allMatches(source))
      int.parse(m[1]!): m[2]!,
  };
  Map<int, int> cmap(String body) => {
    for (final m in RegExp(
      r'<([0-9A-Fa-f]{4})> <([0-9A-Fa-f]{4})>',
    ).allMatches(body.substring(body.indexOf('beginbfchar'))))
      int.parse(m[1]!, radix: 16): int.parse(m[2]!, radix: 16),
  };
  final unicode = <int, Map<int, int>>{};
  for (final MapEntry(key: n, value: body) in objects.entries) {
    final ref = RegExp(r'/ToUnicode (\d+) 0 R').firstMatch(body);
    if (ref == null) continue;
    final target = objects[int.parse(ref[1]!)];
    if (target != null && target.contains('beginbfchar')) {
      unicode[n] = cmap(target);
    }
  }
  final words = <String>[];
  final ops = RegExp(r'/F(\d+) [\d.]+ Tf|\[<([0-9A-Fa-f]*)>\]TJ');
  for (final body in objects.values) {
    if (!body.contains('stream') || body.contains('beginbfchar')) continue;
    Map<int, int>? font;
    for (final m in ops.allMatches(body)) {
      if (m[1] != null) {
        font = unicode[int.parse(m[1]!)];
        continue;
      }
      final hex = m[2]!;
      final codes = [
        for (var i = 0; i + 4 <= hex.length; i += 4)
          int.parse(hex.substring(i, i + 4), radix: 16),
      ];
      words.add(String.fromCharCodes([for (final c in codes) font?[c] ?? c]));
    }
  }
  return words.join(' ');
}
