import 'dart:convert';
import 'dart:io';

import 'package:sfa_config/sfa_config.dart';
import 'package:test/test.dart';

// Shared fixtures (RFC-2 «Общие тест-фикстуры»); @sfa/config runs the same files.
const _fixturesDir = '../../../../contracts/fixtures';

Object? _readJson(String path) =>
    jsonDecode(File('$_fixturesDir/$path').readAsStringSync());

void main() {
  final schemaFixtures =
      (Directory('$_fixturesDir/schema').listSync().whereType<File>().toList()
            ..sort((a, b) => a.path.compareTo(b.path)))
          .where((f) => f.path.endsWith('.json'))
          .map((f) => jsonDecode(f.readAsStringSync()) as Map<String, Object?>)
          .toList();

  Object? documentOf(Map<String, Object?> fixture) =>
      fixture['config'] is String
      ? _readJson(fixture['config'] as String)
      : fixture['document'];

  group('schema fixtures', () {
    test('are found', () => expect(schemaFixtures, isNotEmpty));

    for (final fixture in schemaFixtures) {
      final expected = fixture['expect'] as Map<String, Object?>;
      final parses = expected['device_parses'] as bool;
      test(fixture['name'], () {
        final document = jsonEncode(documentOf(fixture));
        if (parses) {
          expect(() => parseVisitConfig(document), returnsNormally);
        } else {
          expect(() => parseVisitConfig(document), throwsFormatException);
        }
      });
    }

    test('a valid config survives a JSON round trip', () {
      for (final fixture in schemaFixtures) {
        final expected = fixture['expect'] as Map<String, Object?>;
        if (expected['valid'] != true) continue;
        final first = parseVisitConfig(jsonEncode(documentOf(fixture)));
        final again = parseVisitConfig(jsonEncode(first.toJson()));
        expect(
          again.toJson(),
          first.toJson(),
          reason: fixture['name'] as String,
        );
      }
    });
  });

  group('parseVisitConfig', () {
    final standard = parseVisitConfig(
      jsonEncode(_readJson('configs/standard_visit.json')),
    );

    test('reads the RFC-2 example into typed models', () {
      final template = standard.templates.single;
      expect(template.allowUnplanned, isTrue);
      expect(template.gps?.required, isTrue);
      expect(template.gps?.radiusM, isNull);
      expect(template.duration?.maxMinutes, 120);

      final availability = template.blocks[1];
      final repeat = availability.repeat as RepeatPerProduct;
      expect(repeat.productList, 'core_assortment');
      expect(repeat.productFilter, isNull);

      final price = availability.questions[1] as MoneyQuestion;
      expect(price.min, '0.01');
      final shown = price.visibleIf as QuestionCompare;
      expect(shown.q, 'on_shelf');
      expect(shown.op, Op.eq);
      expect(shown.value, isTrue);

      final reason = availability.questions[2] as SelectQuestion;
      expect(reason.options.map((o) => o.key), ['no_stock', 'delisted']);

      final promo = template.blocks[2];
      expect((promo.visibleIf as OutletAttrCompare).attr, 'format');
      expect((promo.questions.single as DaterangeQuestion).maxDays, 60);
    });

    test('fills in schema defaults', () {
      final config = parseVisitConfig(
        jsonEncode((_readJson('schema/valid-minimal.json') as Map)['document']),
      );
      final block = config.templates.single.blocks.single;
      expect(config.templates.single.allowUnplanned, isFalse);
      expect(block.required, isFalse);
      expect(block.repeat, isA<RepeatSingle>());
      final question = block.questions.single as BooleanQuestion;
      expect(question.required, isFalse);
      expect(question.toJson(), {
        'type': 'boolean',
        'key': 'q1',
        'label': 'Q',
        'required': false,
      });
    });

    test('exposes common question fields on the sealed type', () {
      final config = parseVisitConfig(
        jsonEncode(
          (_readJson('schema/valid-all-question-types.json')
              as Map)['document'],
        ),
      );
      final questions = config.templates.single.blocks.single.questions;
      expect(questions.map((q) => q.type), [
        'boolean',
        'number',
        'money',
        'text',
        'select',
        'multiselect',
        'photo',
        'date',
        'daterange',
      ]);
      expect(questions.first.hint, 'Hint');
      expect((questions[6] as PhotoQuestion).allowGallery, isTrue);
      expect((questions[1] as NumberQuestion).integer, isTrue);
    });

    test('reads nested conditions and list literals', () {
      final config = parseVisitConfig(
        jsonEncode(
          (_readJson('schema/valid-nested-conditions.json') as Map)['document'],
        ),
      );
      final appliesTo = config.templates.single.appliesTo as AnyCondition;
      final inList = appliesTo.any.first as OutletAttrCompare;
      expect(inList.op, Op.inValue);
      expect(inList.value, ['hyper', 'super']);
      expect(appliesTo.any.last, isA<NotCondition>());
    });

    test('reads a whole double as an integer and rejects a fraction', () {
      final fixture = _readJson('schema/valid-integer-as-float.json')! as Map;
      final document = fixture['document']! as Map<String, Object?>;
      final config = parseVisitConfig(jsonEncode(document));
      expect(config.templates.single.gps?.radiusM, 150);
      expect(config.templates.single.duration?.minMinutes, 5);

      final gps = (document['templates']! as List).single['gps'] as Map;
      gps['radius_m'] = 150.5;
      expect(
        () => parseVisitConfig(jsonEncode(document)),
        throwsFormatException,
      );
    });

    test('rejects a document that is not a JSON object', () {
      expect(() => parseVisitConfig('[]'), throwsFormatException);
    });

    test('knows schema version 1', () => expect(maxSchemaVersion, 1));
  });
}
