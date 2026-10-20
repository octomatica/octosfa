import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/visits.dart' show SnapshotItem;
import 'package:sfa/features/visit/product_rows.dart';
import 'package:sfa/features/visit/visit_bloc.dart';
import 'package:sfa_config/sfa_config.dart' hide Duration;

import '../helpers/product_block.dart';

/// Filters and «Mark the rest» of a per_product block (task 2.13, RFC-4 «Блок по SKU»).
void main() {
  final template = parseVisitConfig(productBlockConfig()).templates.single;
  final block = template.blocks.first;
  const items = [
    SnapshotItem(
      id: 'a',
      externalCode: 'SKU-A1',
      name: 'Cola Zero',
      attrs: {'brand': 'X', 'category': 'drinks'},
    ),
    SnapshotItem(
      id: 'b',
      externalCode: 'SKU-B2',
      name: 'Fanta',
      attrs: {'brand': 'Y', 'category': 'drinks'},
    ),
    SnapshotItem(
      id: 'c',
      externalCode: 'SKU-C3',
      name: 'Chips',
      attrs: {'brand': 'X', 'category': 'snacks'},
    ),
    SnapshotItem(id: 'd', externalCode: 'SKU-D4', name: 'Water'),
  ];
  // b is filled in, c started with a gap, a and d not started; on_shelf hidden for d.
  final state = VisitState(
    started: const {'avail@b', 'avail@c'},
    errors: const [
      AnswerError(key: 'price', product: 'c', code: AnswerErrorCode.required),
      // An error of another block does not count here.
      AnswerError(key: 'note', code: AnswerErrorCode.tooLong),
    ],
    visibility: const {
      'on_shelf@a': true,
      'on_shelf@b': true,
      'on_shelf@c': true,
      'on_shelf@d': false,
    },
  );

  List<String> ids(RowFilters filters, [VisitState? s]) => [
    for (final i in filterRows(
      items,
      filters,
      (p) => rowStatus(s ?? state, block, p),
      (p) => rowStarted(s ?? state, block, p),
    ))
      i.id,
  ];

  test('row status: empty, filled in, a gap', () {
    expect(
      [for (final i in items) rowStatus(state, block, i.id)],
      [RowStatus.empty, RowStatus.done, RowStatus.gap, RowStatus.empty],
    );
  });

  test('a finish check marks a row that is not started as a gap', () {
    final checked = state.copyWith(
      gaps: () => [
        Gap(block: block, code: AnswerErrorCode.required, product: 'a'),
      ],
    );
    expect(rowStatus(checked, block, 'a'), RowStatus.gap);
    expect(ids(const RowFilters(status: RowFilter.gaps), checked), ['a', 'c']);
    // Still not filled in: «Not filled» and «Mark the rest» keep it.
    expect(ids(const RowFilters(status: RowFilter.unfilled), checked), [
      'a',
      'd',
    ]);
    expect(restToMark(checked, block, items), ['a']);
  });

  test('search by name and code, any case, around spaces', () {
    expect(ids(const RowFilters(query: ' cola ')), ['a']);
    expect(ids(const RowFilters(query: 'sku-c')), ['c']);
    expect(ids(const RowFilters(query: 'zz')), isEmpty);
    expect(ids(const RowFilters()), ['a', 'b', 'c', 'd']);
  });

  test('status chips, brand and category combine', () {
    expect(ids(const RowFilters(status: RowFilter.unfilled)), ['a', 'd']);
    expect(ids(const RowFilters(status: RowFilter.gaps)), ['c']);
    expect(ids(const RowFilters(brand: 'X')), ['a', 'c']);
    expect(ids(const RowFilters(category: 'drinks')), ['a', 'b']);
    expect(
      ids(const RowFilters(brand: 'X', category: 'drinks', query: 'sku')),
      ['a'],
    );
    final filters = const RowFilters(
      brand: 'X',
      category: 'drinks',
    ).copyWith(brand: () => null, status: RowFilter.unfilled);
    expect(ids(filters), ['a']);
  });

  test('«Mark the rest» takes the empty rows whose first question shows', () {
    expect(restToMark(state, block, items), ['a']);
    expect(restToMark(state, block, items.skip(1).toList()), isEmpty);
  });

  test('«Mark the rest» needs a yes/no first question', () {
    final other = parseVisitConfig(productBlockConfig())
        .templates
        .single
        .blocks
        .last;
    expect(markRestQuestion(block)?.key, 'on_shelf');
    expect(markRestQuestion(other), isNull);
    expect(restToMark(state, other, items), isEmpty);
  });

  test('brand and category of a SKU; an empty value is none', () {
    expect(brandOf(items.first), 'X');
    expect(categoryOf(items.last), isNull);
    expect(
      brandOf(
        const SnapshotItem(
          id: 'e',
          externalCode: 'E',
          name: 'E',
          attrs: {'brand': ''},
        ),
      ),
      isNull,
    );
  });
}
