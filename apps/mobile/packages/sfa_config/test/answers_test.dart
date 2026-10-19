import 'dart:convert';
import 'dart:io';

import 'package:sfa_config/sfa_config.dart';
import 'package:test/test.dart';

// Shared fixtures (RFC-2 «Общие тест-фикстуры», ADR-0016, ADR-0025); @sfa/config runs the same
// files.
const _fixturesDir = '../../../../contracts/fixtures';

String _read(String path) => File('$_fixturesDir/$path').readAsStringSync();

Template _template(String configPath, String key) =>
    parseVisitConfig(_read(configPath)).templates
        .singleWhere((t) => t.key == key);

List<Map<String, Object?>> _json(List<AnswerError> errors) => [
  for (final e in errors) e.toJson(),
];

Product _product(Object? json) => switch (json) {
  final String id => Product(id: id),
  final Map<String, Object?> p => Product(
    id: p['id']! as String,
    attrs: (p['attrs'] as Map<String, Object?>?) ?? const {},
  ),
  _ => throw FormatException('product: $json'),
};

/// The context of a fixture: one assortment, filtered into the snapshot of each per_product
/// block.
AnswerContext _context(Template template, Map<String, Object?> context) {
  final outlet = (context['outlet'] as Map<String, Object?>?) ?? const {};
  final assortment = [
    for (final p in (context['products'] as List?) ?? const []) _product(p),
  ];
  return AnswerContext(
    outlet: outlet,
    snapshots: {
      for (final block in template.blocks)
        if (block.repeat case final RepeatPerProduct repeat)
          block.key: productSnapshot(repeat, outlet, assortment),
    },
    date: context['date'] as String?,
  );
}

/// Codes in the full table «Коды ошибок» of ADR-0025: the first column, in order.
List<String> _adrCodes() {
  final adr = File('../../../../docs/adr/0025-answer-validation-all-types.md')
      .readAsStringSync();
  final table = adr.substring(adr.indexOf('**7. Коды ошибок**'));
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
    test(
      'are found: at least 50 beyond the 35 of slice 1 (task 2.2)',
      () => expect(fixtures.length, greaterThanOrEqualTo(85)),
    );

    for (final fixture in fixtures) {
      test(fixture['name'], () {
        final template = _template(
          fixture['config']! as String,
          fixture['template']! as String,
        );
        final context = _context(
          template,
          fixture['context'] as Map<String, Object?>? ?? const {},
        );
        final answers = (fixture['answers']! as List)
            .map((a) => Answer.fromJson(a as Map<String, Object?>))
            .toList();
        final expect_ = fixture['expect']! as Map<String, Object?>;
        final expected = (expect_['errors']! as List)
            .map((e) => AnswerError.fromJson(e as Map<String, Object?>))
            .toList();
        expect(
          _json(validateAnswers(template, answers, context)),
          _json(expected),
        );
        final kept = expect_['answers'] as List?;
        if (kept != null) {
          expect(
            [
              for (final a in withoutHidden(template, answers, context))
                a.toJson(),
            ],
            [
              for (final a in kept)
                Answer.fromJson(a as Map<String, Object?>).toJson(),
            ],
          );
        }
      });
    }
  });

  group('validateAnswers', () {
    final types = _template('configs/answer_types.json', 'types');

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

    test('a relative date bound needs the visit date', () {
      const answers = [Answer(key: 'expiry', value: '2026-03-01')];
      expect(() => validateAnswers(types, answers), throwsArgumentError);
      expect(
        () => validateAnswers(
          types,
          answers,
          const AnswerContext(date: '2026-02-30'),
        ),
        throwsArgumentError,
      );
    });

    test('an absolute date bound does not need the visit date', () {
      expect(
        validateAnswers(types, const [
          Answer(key: 'delivered', value: '2026-06-01'),
        ]),
        isEmpty,
      );
    });

    test('a relative bound of more days than any date has is always met', () {
      final template = single({
        'key': 'd',
        'type': 'date',
        'label': 'D',
        'min': '-9999999999d',
        'max': '+9999999999d',
      });
      const context = AnswerContext(date: '2026-03-01');
      for (final value in ['0001-01-01', '9999-12-31']) {
        expect(
          validateAnswers(template, [Answer(key: 'd', value: value)], context),
          isEmpty,
        );
      }
    });

    test('an absolute bound that is not a date is a broken config', () {
      final template = single({
        'key': 'd',
        'type': 'date',
        'label': 'D',
        'min': 'soon',
      });
      expect(
        () => validateAnswers(template, const [
          Answer(key: 'd', value: '2026-01-01'),
        ]),
        throwsArgumentError,
      );
    });

    test('a per_product block needs its snapshot; an empty one is given as '
        '[]', () {
      final perSku = _template('configs/answer_types.json', 'per_sku');
      expect(() => validateAnswers(perSku, const []), throwsArgumentError);
      expect(() => withoutHidden(perSku, const []), throwsArgumentError);
      expect(
        validateAnswers(
          perSku,
          const [],
          const AnswerContext(
            snapshots: {'avail': [], 'promo': [], 'hyper_sku': []},
          ),
        ),
        isEmpty,
      );
    });

    test('an absolute bound that does not exist is a broken config', () {
      final template = single({
        'key': 'd',
        'type': 'date',
        'label': 'D',
        'max': '2026-02-31',
      });
      expect(
        () => validateAnswers(template, const [
          Answer(key: 'd', value: '2026-01-01'),
        ]),
        throwsArgumentError,
      );
    });
  });

  group('answer contract (contracts/visit-answers.schema.json)', () {
    test('error codes are exactly those of ADR-0025, in its order', () {
      expect(_adrCodes(), hasLength(12));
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
