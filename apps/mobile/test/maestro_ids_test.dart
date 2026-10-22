import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// Ids the Maestro flows of maestro/ select (`id: …`); `${…}` of a flow's environment stays in.
/// Ids of Android's own screens (`com.android.documentsui:id/…`) are not the app's.
Set<String> flowIds() => {
  for (final f in Directory(
    'maestro',
  ).listSync(recursive: true).whereType<File>())
    if (f.path.endsWith('.yaml'))
      for (final m in RegExp(
        r'''^\s*-?\s*id:\s*["']?([^"'\s#]+)''',
        multiLine: true,
      ).allMatches(f.readAsStringSync()))
        if (!m[1]!.contains(':id/')) m[1]!,
};

/// Ids named in lib/ with `TestId('…')`, as patterns: an interpolation matches any text.
List<RegExp> appIds() => [
  for (final f in Directory('lib').listSync(recursive: true).whereType<File>())
    if (f.path.endsWith('.dart'))
      for (final m in RegExp(
        r"TestId\(\s*'([^']+)'",
      ).allMatches(f.readAsStringSync()))
        RegExp(
          '^${m[1]!.split(RegExp(r'\$\{[^}]*\}|\$\w+')).map(RegExp.escape).join('.+')}\$',
        ),
];

void main() {
  test('every id a Maestro flow selects is a TestId of the app (ADR-0071)', () {
    final ids = flowIds();
    expect(ids, isNotEmpty);
    final named = appIds();
    final missing = [
      for (final id in ids)
        // An id with the flow's environment in it (outlet.${OUTLET_ID}): any value.
        if (!named.any(
          (p) => p.hasMatch(id.replaceAll(RegExp(r'\$\{[^}]*\}'), 'x')),
        ))
          id,
    ];
    expect(
      missing,
      isEmpty,
      reason: 'wrap the widget in TestId with the same id as its Key',
    );
  });
}
