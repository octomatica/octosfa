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
}
