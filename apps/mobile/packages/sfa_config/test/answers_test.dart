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

AnswerError _error(Map<String, Object?> json) => AnswerError(
  json['key']! as String,
  AnswerErrorCode.values.singleWhere((c) => c.json == json['code']),
  product: json['product'] as String?,
);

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
            .map((e) => _error(e as Map<String, Object?>))
            .toList();
        expect(validateAnswers(template, answers), expected);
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
        () => validateAnswers(template, [const Answer('q', value: 'x')]),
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

  group('AnswerError', () {
    test('serializes like the fixtures', () {
      expect(
        const AnswerError(
          'q',
          AnswerErrorCode.unknownProduct,
          product: 'sku_1',
        ).toJson(),
        {'key': 'q', 'product': 'sku_1', 'code': 'unknown_product'},
      );
      expect(const AnswerError('b', AnswerErrorCode.required).toJson(), {
        'key': 'b',
        'code': 'required',
      });
    });

    test('compares by value', () {
      const a = AnswerError('q', AnswerErrorCode.duplicate);
      expect(a, const AnswerError('q', AnswerErrorCode.duplicate));
      expect(
        a.hashCode,
        const AnswerError('q', AnswerErrorCode.duplicate).hashCode,
      );
      expect(a, isNot(const AnswerError('q', AnswerErrorCode.required)));
      expect(a.toString(), contains('duplicate'));
    });
  });
}
