import 'dart:convert';
import 'dart:io';

import 'package:sfa_config/sfa_config.dart';
import 'package:test/test.dart';

// Shared fixtures (RFC-2 «Общие тест-фикстуры», ADR-0016); @sfa/config runs the same files.
const _fixturesDir = '../../../../contracts/fixtures';

String _read(String path) => File('$_fixturesDir/$path').readAsStringSync();

Template _template(String configPath, String key) =>
    parseVisitConfig(_read(configPath)).templates
        .singleWhere((t) => t.key == key);

List<Map<String, Object?>> _json(List<AnswerError> errors) => [
  for (final e in errors) e.toJson(),
];

/// Codes in the table «Коды ошибок» of ADR-0016: the first column, in order.
List<String> _adrCodes() {
  final adr = File('../../../../docs/adr/0016-answer-validation-codes.md')
      .readAsStringSync();
  final table = adr.substring(adr.indexOf('**2. Коды ошибок**'));
  final rows = table.substring(
    0,
    table.indexOf('\n\n', table.indexOf('| Код |')),
  );
  return [
    for (final m in RegExp(
      r'^\| `([a-z_]+)` \|',
      multiLine: true,
    ).allMatches(rows))
      m.group(1)!,
  ];
}

void main() {
  final fixtures =
      (Directory('$_fixturesDir/answers').listSync().whereType<File>().toList()
            ..sort((a, b) => a.path.compareTo(b.path)))
          .where((f) => f.path.endsWith('.json'))
          .map((f) => jsonDecode(f.readAsStringSync()) as Map<String, Object?>)
          .toList();

  group('answer fixtures', () {
    test('are found', () => expect(fixtures, isNotEmpty));

    for (final fixture in fixtures) {
      test(fixture['name'], () {
        final template = _template(
          fixture['config']! as String,
          fixture['template']! as String,
        );
        final answers = (fixture['answers']! as List)
            .map((a) => Answer.fromJson(a as Map<String, Object?>))
            .toList();
        final expected = ((fixture['expect']! as Map)['errors']! as List)
            .map((e) => AnswerError.fromJson(e as Map<String, Object?>))
            .toList();
        expect(_json(validateAnswers(template, answers)), _json(expected));
      });
    }
  });

  group('validateAnswers', () {
    test('refuses constructs that slice 1 does not support yet', () {
      final template = _template(
        'configs/standard_visit.json',
        'standard_visit',
      );
      expect(() => validateAnswers(template, []), throwsUnsupportedError);
    });

    Template single(Map<String, Object?> question) => Template.fromJson({
      'key': 't',
      'title': 'T',
      'blocks': [
        {
          'key': 'b',
          'title': 'B',
          'repeat': {'mode': 'single'},
          'questions': [question],
        },
      ],
    });

    test('refuses a question type that slice 1 does not support yet', () {
      final template = single({'key': 'q', 'type': 'text', 'label': 'Q'});
      expect(
        () => validateAnswers(template, [const Answer(key: 'q', value: 'x')]),
        throwsUnsupportedError,
      );
    });

    test('refuses visible_if on a question', () {
      final template = single({
        'key': 'q',
        'type': 'boolean',
        'label': 'Q',
        'visible_if': {'attr': 'a', 'op': 'answered'},
      });
      expect(() => validateAnswers(template, []), throwsUnsupportedError);
    });
  });

  group('answer contract (contracts/visit-answers.schema.json)', () {
    test('error codes are exactly those of ADR-0016, in its order', () {
      expect(_adrCodes(), hasLength(7));
      expect([for (final c in AnswerErrorCode.values) c.json], _adrCodes());
    });

    test('an error serializes like the fixtures', () {
      expect(
        const AnswerError(
          key: 'q',
          code: AnswerErrorCode.unknownProduct,
          product: 'sku_1',
        ).toJson(),
        {'key': 'q', 'product': 'sku_1', 'code': 'unknown_product'},
      );
      expect(
        const AnswerError(key: 'b', code: AnswerErrorCode.required).toJson(),
        {'key': 'b', 'code': 'required'},
      );
    });

    test('an answer reads null and missing product alike; any JSON value', () {
      final a = Answer.fromJson({
        'key': 'q',
        'product': null,
        'value': {'from': '2026-10-01', 'to': '2026-10-02'},
      });
      expect(a.product, isNull);
      expect(a.toJson(), {
        'key': 'q',
        'value': {'from': '2026-10-01', 'to': '2026-10-02'},
      });
      expect(Answer.fromJson({'key': 'q'}).value, isNull);
      expect(() => AnswerErrorCode.fromJson('nope'), throwsFormatException);
    });
  });
}
