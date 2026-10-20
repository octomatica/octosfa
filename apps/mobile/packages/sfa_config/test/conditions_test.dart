import 'dart:convert';
import 'dart:io';

import 'package:sfa_config/sfa_config.dart';
import 'package:test/test.dart';

// Shared fixtures (RFC-2 «Общие тест-фикстуры»); @sfa/config runs the same files.
const _fixturesDir = '../../../../contracts/fixtures';

String _read(String path) => File('$_fixturesDir/$path').readAsStringSync();

Template _template(Map<String, Object?> fixture) {
  final template = fixture['template'];
  if (template is Map<String, Object?>) return Template.fromJson(template);
  return parseVisitConfig(_read(fixture['config']! as String)).templates
      .singleWhere((t) => t.key == template);
}

// The RFC-2 example gives SKU by id only: a SKU without attributes.
Product _product(Object? json) => switch (json) {
  final String id => Product(id: id),
  final Map<String, Object?> p => Product(
    id: p['id']! as String,
    attrs: (p['attrs'] as Map<String, Object?>?) ?? const {},
  ),
  _ => throw FormatException('product: $json'),
};

void main() {
  final fixtures =
      (Directory('$_fixturesDir/conditions')
              .listSync()
              .whereType<File>()
              .toList()
            ..sort((a, b) => a.path.compareTo(b.path)))
          .where((f) => f.path.endsWith('.json'))
          .map((f) => jsonDecode(f.readAsStringSync()) as Map<String, Object?>)
          .toList();

  group('condition fixtures', () {
    test(
      'are found: at least 70 (RFC-2 minimum coverage, task 2.1)',
      () => expect(fixtures.length, greaterThanOrEqualTo(70)),
    );

    for (final fixture in fixtures) {
      test(fixture['name'], () {
        final template = _template(fixture);
        final context = (fixture['context'] as Map<String, Object?>?) ?? {};
        final outlet = (context['outlet'] as Map<String, Object?>?) ?? {};
        final assortment = [
          for (final p in (context['products'] as List?) ?? const [])
            _product(p),
        ];
        final snapshots = {
          for (final block in template.blocks)
            if (block.repeat case final RepeatPerProduct repeat)
              block.key: productSnapshot(repeat, outlet, assortment),
        };
        final expected = fixture['expect']! as Map<String, Object?>;
        final applies = expected['applies'] as bool?;
        final snapshot = expected['snapshot'] as Map<String, Object?>?;
        final visible = expected['visible'] as Map<String, Object?>?;
        expect(applies ?? snapshot ?? visible, isNotNull);

        if (applies != null) {
          expect(templateApplies(template, outlet), applies);
        }
        for (final MapEntry(:key, :value) in (snapshot ?? {}).entries) {
          expect(snapshots[key]?.map((p) => p.id).toList(), value);
        }
        if (visible != null) {
          final answers = [
            for (final a in fixture['answers']! as List)
              Answer.fromJson(a as Map<String, Object?>),
          ];
          final actual = computeVisibility(
            template,
            outlet: outlet,
            snapshots: snapshots,
            answers: answers,
          );
          expect({for (final k in visible.keys) k: actual[k]}, visible);
        }
      });
    }
  });

  group('computeVisibility', () {
    final template = Template.fromJson({
      'key': 't',
      'title': 'T',
      'blocks': [
        {
          'key': 'avail',
          'title': 'Availability',
          'repeat': {'mode': 'per_product', 'product_list': 'core'},
          'questions': [
            {'key': 'on_shelf', 'type': 'boolean', 'label': 'On shelf?'},
          ],
        },
      ],
    });

    test('gives every block and question an entry, per SKU in a per_product '
        'block', () {
      expect(
        computeVisibility(
          template,
          outlet: {},
          snapshots: {
            'avail': const [Product(id: 'sku_1'), Product(id: 'sku_2')],
          },
          answers: const [],
        ),
        {'avail': true, 'on_shelf@sku_1': true, 'on_shelf@sku_2': true},
      );
    });

    test('a per_product block without a snapshot has no SKU', () {
      expect(
        computeVisibility(
          template,
          outlet: {},
          snapshots: {},
          answers: const [],
        ),
        {'avail': true},
      );
    });
  });

  group('attribute fixtures (ADR-0027 п. 1)', () {
    final attributeFixtures =
        (Directory('$_fixturesDir/attributes')
                .listSync()
                .whereType<File>()
                .toList()
              ..sort((a, b) => a.path.compareTo(b.path)))
            .where((f) => f.path.endsWith('.json'))
            .map(
              (f) => jsonDecode(f.readAsStringSync()) as Map<String, Object?>,
            )
            .toList();

    test(
      'are found',
      () => expect(attributeFixtures.length, greaterThanOrEqualTo(8)),
    );

    for (final fixture in attributeFixtures) {
      test(fixture['name'], () {
        final expected = fixture['expect']! as Map<String, Object?>;
        final actual = conditionAttributes(_template(fixture));
        expect(actual.outlet, expected['outlet']);
        expect(actual.products, expected['products']);
      });
    }
  });

  test('visibilityKey', () {
    expect(visibilityKey('q'), 'q');
    expect(visibilityKey('q', 'sku_1'), 'q@sku_1');
  });
}
