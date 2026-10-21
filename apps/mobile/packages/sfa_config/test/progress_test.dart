import 'dart:io';

import 'package:sfa_config/sfa_config.dart';
import 'package:test/test.dart';

const _id1 = '00000000-0000-4000-8000-000000000001';
const _id2 = '00000000-0000-4000-8000-000000000002';

void main() {
  final template = parseVisitConfig(
    File('../../../../contracts/fixtures/configs/slice1_visit.json')
        .readAsStringSync(),
  ).templates.singleWhere((t) => t.key == 'slice1_visit');

  (bool, bool, int, int, int, bool) row(BlockProgress p) =>
      (p.started, p.needed, p.done, p.total, p.errors, p.complete);

  test('an empty visit: required blocks are needed, optional ones are not', () {
    final p = visitProgress(template, const []);

    expect(p.keys, ['before', 'checks', 'promo', 'after']);
    // before: a required question; checks: one required of two; promo: optional, not started;
    // after: required, no required questions, so the block itself is the item.
    expect(row(p['before']!), (false, true, 0, 1, 1, false));
    expect(row(p['checks']!), (false, true, 0, 1, 1, false));
    expect(row(p['promo']!), (false, false, 0, 0, 0, false));
    expect(row(p['after']!), (false, true, 0, 1, 1, false));
  });

  test('progress follows the validator', () {
    final p = visitProgress(template, const [
      Answer(key: 'shelf_photo_before', value: [_id1]),
      Answer(key: 'price_tags_ok', value: true),
      Answer(key: 'promo_present', value: true),
      Answer(key: 'promo_photo', value: [_id2]),
      Answer(key: 'shelf_photo_after', value: <Object?>[]),
    ]);

    expect(row(p['before']!), (true, true, 1, 1, 0, true));
    // Started by an optional answer: the required one is still missing.
    expect(row(p['checks']!), (true, true, 0, 1, 1, false));
    // Started: its required question is answered, but the photos are below min_count.
    expect(row(p['promo']!), (true, true, 1, 1, 1, false));
    // An empty photo list does not start a block.
    expect(row(p['after']!), (false, true, 0, 1, 1, false));
  });

  test('a finished visit has every block complete or not needed', () {
    final answers = const [
      Answer(key: 'shelf_photo_before', value: [_id1]),
      Answer(key: 'display_ok', value: false),
      Answer(key: 'shelf_photo_after', value: [_id2]),
    ];
    expect(validateAnswers(template, answers), isEmpty);

    final p = visitProgress(template, answers);

    expect(p.values.every((b) => b.complete || !b.needed), isTrue);
    expect(row(p['after']!), (true, true, 1, 1, 0, true));
  });

  test('an invalid answer to a required question does not count as done', () {
    final p = visitProgress(template, const [
      Answer(key: 'display_ok', value: 'yes'),
    ]);

    expect(row(p['checks']!), (true, true, 0, 1, 1, false));
  });

  test('isBlockStarted ignores answers that name a product', () {
    final checks = template.blocks.singleWhere((b) => b.key == 'checks');
    expect(
      isBlockStarted(template, checks, const [
        Answer(key: 'display_ok', value: true, product: _id1),
      ]),
      isFalse,
    );
    expect(
      isBlockStarted(template, checks, const [
        Answer(key: 'display_ok', value: true),
      ]),
      isTrue,
    );
  });
  group('conditions', () {
    final conditional = parseVisitConfig('''
{"schema_version": 1, "config_version": 1, "published_at": "2026-10-19T00:00:00Z",
 "currency": "PLN", "templates": [{"key": "t", "title": "T", "blocks": [
  {"key": "main", "title": "Main", "required": true, "repeat": {"mode": "single"},
   "questions": [
    {"key": "promo_present", "type": "boolean", "label": "Promo?", "required": true},
    {"key": "promo_period", "type": "daterange", "label": "Period", "required": true,
     "visible_if": {"q": "promo_present", "op": "eq", "value": true}}]},
  {"key": "hyper", "title": "Hyper", "required": true, "repeat": {"mode": "single"},
   "visible_if": {"attr": "channel", "op": "eq", "value": "hyper"},
   "questions": [{"key": "endcap", "type": "boolean", "label": "Endcap", "required": true}]}
 ]}]}
''').templates.single;

    test('a hidden question is not counted, a hidden block is not needed', () {
      var p = visitProgress(conditional, const [
        Answer(key: 'promo_present', value: false),
      ], const AnswerContext(outlet: {'channel': 'super'}));
      expect(row(p['main']!), (true, true, 1, 1, 0, true));
      expect(p['hyper']!.visible, isFalse);
      expect(row(p['hyper']!), (false, false, 0, 0, 0, false));

      p = visitProgress(conditional, const [
        Answer(key: 'promo_present', value: true),
        Answer(key: 'endcap', value: true),
      ], const AnswerContext(outlet: {'channel': 'hyper'}));
      expect(row(p['main']!), (true, true, 1, 2, 1, false));
      expect(p['hyper']!.visible, isTrue);
      expect(row(p['hyper']!), (true, true, 1, 1, 0, true));
    });

    test('the answer to a question hidden again does not count', () {
      final p = visitProgress(conditional, const [
        Answer(key: 'promo_present', value: false),
        Answer(
          key: 'promo_period',
          value: {'from': '2026-10-01', 'to': '2026-10-10'},
        ),
      ]);
      expect(row(p['main']!), (true, true, 1, 1, 0, true));
    });
  });

  group('per_product', () {
    final perSku = parseVisitConfig(
      File('../../../../contracts/fixtures/configs/answer_types.json')
          .readAsStringSync(),
    ).templates.singleWhere((t) => t.key == 'per_sku');
    const sku1 = '00000000-0000-4000-8000-0000000000a1';
    const sku2 = '00000000-0000-4000-8000-0000000000a2';
    const context = AnswerContext(
      snapshots: {
        'avail': [Product(id: sku1), Product(id: sku2)],
        'promo': [],
        'hyper_sku': [],
      },
    );

    test('a required block counts every SKU of its snapshot', () {
      var p = visitProgress(perSku, const [], context);
      expect(row(p['avail']!), (false, true, 0, 2, 2, false));

      p = visitProgress(perSku, const [
        Answer(key: 'on_shelf', value: true, product: sku1),
        Answer(key: 'shelf_price', value: '4.99', product: sku1),
        Answer(key: 'on_shelf', value: true, product: sku2),
      ], context);
      // SKU 2 still needs its price.
      expect(row(p['avail']!), (true, true, 1, 2, 1, false));
    });

    test('startedScopes names each started SKU; hidden and empty answers start none', () {
      final scopes = startedScopes(perSku, const [
        Answer(key: 'on_shelf', value: false, product: sku1),
        // Hidden while on_shelf of SKU 2 has no answer: does not start it.
        Answer(key: 'shelf_price', value: '4.99', product: sku2),
        Answer(key: 'store_open', value: true),
      ], context);
      expect(scopes, {'avail@$sku1', 'intro'});
    });

    test('an empty snapshot needs nothing', () {
      final p = visitProgress(
        perSku,
        const [],
        const AnswerContext(
          snapshots: {'avail': [], 'promo': [], 'hyper_sku': []},
        ),
      );
      expect(row(p['avail']!), (false, true, 0, 0, 0, false));
    });
  });

  test('dateBound resolves absolute and relative bounds', () {
    expect(dateBound('2026-02-28', null), '2026-02-28');
    expect(dateBound('-30d', '2026-10-19'), '2026-09-19');
    expect(dateBound('+1d', '2024-02-28'), '2024-02-29');
    expect(dateBound('+0d', '2000-03-01'), '2000-03-01');
    expect(dateBound('-1d', '1970-01-01'), '1969-12-31');
    expect(dateBound('+99999999999d', '2026-10-19'), '9999-12-31');
    expect(dateBound('-99999999999d', '2026-10-19'), '0000-01-01');
    expect(() => dateBound('-1d', null), throwsArgumentError);
    expect(() => dateBound('2026-02-31', null), throwsArgumentError);
  });
}
