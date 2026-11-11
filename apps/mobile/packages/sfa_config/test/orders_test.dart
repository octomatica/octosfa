import 'dart:convert';
import 'dart:io';

import 'package:sfa_config/sfa_config.dart';
import 'package:test/test.dart';

// Shared fixtures (ADR-0129); @sfa/config runs the same files.
const _fixturesDir = '../../../../contracts/fixtures/orders';

typedef _Json = Map<String, Object?>;

List<String> _strings(Object? list) => (list! as List).cast<String>();

ContractNotice? _notice(Object? json) => switch (json) {
  null => null,
  'no_contracts' => ContractNotice.noContracts,
  'contract_gone' => ContractNotice.contractGone,
  _ => throw FormatException('notice: $json'),
};

DeliveryDateIssue? _issue(Object? json) => switch (json) {
  null => null,
  'delivery_date_invalid' => DeliveryDateIssue.invalid,
  'delivery_date_not_future' => DeliveryDateIssue.notFuture,
  'delivery_date_too_late' => DeliveryDateIssue.tooLate,
  'delivery_date_closed' => DeliveryDateIssue.closed,
  _ => throw FormatException('issue: $json'),
};

void main() {
  final fixtures =
      (Directory(_fixturesDir).listSync().whereType<File>().toList()
            ..sort((a, b) => a.path.compareTo(b.path)))
          .where((f) => f.path.endsWith('.json'))
          .map((f) => jsonDecode(f.readAsStringSync()) as _Json)
          .toList();
  Iterable<_Json> of(String check) =>
      fixtures.where((f) => f['check'] == check);

  test('every fixture has a known check', () {
    const known = [
      'price_list',
      'contract',
      'totals',
      'discount',
      'delivery_date',
    ];
    for (final f in fixtures) {
      expect(known, contains(f['check']), reason: f['name'] as String?);
    }
  });

  group('price list fixtures (spec §8)', () {
    for (final f in of('price_list')) {
      test(f['name'], () {
        final input = f['input']! as _Json;
        final result = resolvePriceList(
          product: input['product']! as String,
          groups: _strings(input['groups']),
          base: input['base'] as String?,
          rules: [
            for (final r in (input['rules']! as List).cast<_Json>())
              PriceRule(
                product: r['product'] as String?,
                group: r['group'] as String?,
                priceList: r['price_list']! as String,
              ),
          ],
          pricedIn: _strings(input['priced_in']),
        );
        expect(result, (f['expect']! as _Json)['price_list']);
      });
    }
  });

  group('contract fixtures (spec §7.3)', () {
    for (final f in of('contract')) {
      test(f['name'], () {
        final input = f['input']! as _Json;
        final settings = input['settings']! as _Json;
        final header = input['header']! as _Json;
        final result = applyContractRules(
          allowPriceListEdit: settings['allow_price_list_edit']! as bool,
          allowWarehouseEdit: settings['allow_warehouse_edit']! as bool,
          header: OrderHeader(
            contract: header['contract'] as String?,
            priceList: header['price_list'] as String?,
            warehouse: header['warehouse'] as String?,
          ),
          contracts: [
            for (final c in (input['contracts']! as List).cast<_Json>())
              OrderContract(
                id: c['id']! as String,
                active: c['active']! as bool,
                priceList: c['price_list']! as String,
                warehouse: c['warehouse'] as String?,
              ),
          ],
          priceLists: _strings(input['price_lists']),
          warehouses: _strings(input['warehouses']),
          select: input['select'] as String?,
        );
        final e = f['expect']! as _Json;
        expect(
          [result.contract, result.priceList, result.warehouse, result.notice],
          [
            e['contract'],
            e['price_list'],
            e['warehouse'],
            _notice(e['notice']),
          ],
        );
      });
    }
  });

  group('totals fixtures (spec §11)', () {
    for (final f in of('totals')) {
      test(f['name'], () {
        final input = f['input']! as _Json;
        final result = orderTotals(
          currency: input['currency']! as String,
          vatRate: input['vat_rate']! as String,
          orderDiscount: input['order_discount'] as String?,
          lines: [
            for (final l in (input['lines']! as List).cast<_Json>())
              TotalsLine(
                quantity: l['quantity']! as int,
                price: l['price'] as String?,
                discount: l['discount'] as String?,
                vatRate: l['vat_rate'] as String?,
                weightKg: l['weight_kg']! as String,
              ),
          ],
        );
        final e = f['expect']! as _Json;
        expect([
          for (final l in result.lines)
            l == null
                ? null
                : {
                    'discounted_unit': l.discountedUnit,
                    'sum': l.sum,
                    'vat': l.vat,
                    'weight_kg': l.weightKg,
                  },
        ], e['lines']);
        expect(result.lineCount, e['line_count']);
        expect(result.totalQuantity, e['total_quantity']);
        expect(result.totalSum, e['total_sum']);
        expect(result.totalVat, e['total_vat']);
        expect(result.totalWeightKg, e['total_weight_kg']);
      });
    }
  });

  group('discount fixtures (spec §11.3)', () {
    for (final f in of('discount')) {
      for (final c in (f['cases']! as List).cast<_Json>()) {
        test(jsonEncode(c['input']), () {
          final result = parseDiscount(c['input']! as String);
          expect(result.valid, c['valid']);
          expect(result.value, c['value']);
        });
      }
    }
  });

  // `now` and `time_zone` give `today` in @sfa/config (`zonedDate`); the app
  // gets it with `localDate` over package:timezone, tested in apps/mobile.
  group('delivery date fixtures (spec §7.4)', () {
    for (final f in of('delivery_date')) {
      test(f['name'], () {
        final input = f['input']! as _Json;
        final e = f['expect']! as _Json;
        final today = input['today']! as String;
        final window = deliveryWindow(today);
        expect([window.earliest, window.latest], [e['earliest'], e['latest']]);
        for (final MapEntry(:key, :value) in (e['dates']! as _Json).entries) {
          expect(
            checkDeliveryDate(key, today, _strings(input['closed_days'])),
            _issue(value),
            reason: key,
          );
        }
      });
    }
  });

  group('programming errors', () {
    const line = TotalsLine(quantity: 1, price: '1', weightKg: '0');
    OrderTotals totals({
      List<TotalsLine> lines = const [line],
      String vatRate = '23',
      String? orderDiscount,
    }) => orderTotals(
      currency: 'PLN',
      vatRate: vatRate,
      orderDiscount: orderDiscount,
      lines: lines,
    );

    final cases = <String, OrderTotals Function()>{
      'a zero quantity': () => totals(
        lines: [const TotalsLine(quantity: 0, price: '1', weightKg: '0')],
      ),
      'a quantity beyond 2^53': () => totals(
        lines: [
          const TotalsLine(
            quantity: 9007199254740992,
            price: '1',
            weightKg: '0',
          ),
        ],
      ),
      'a negative price': () => totals(
        lines: [const TotalsLine(quantity: 1, price: '-1', weightKg: '0')],
      ),
      'a price in exponent form': () => totals(
        lines: [const TotalsLine(quantity: 1, price: '1e2', weightKg: '0')],
      ),
      'a weight with a comma': () => totals(
        lines: [const TotalsLine(quantity: 1, price: '1', weightKg: '0,5')],
      ),
      'a discount over 100': () => totals(orderDiscount: '100.5'),
      'a malformed VAT rate': () => totals(vatRate: '23%'),
      'a malformed line VAT rate': () => totals(
        lines: [
          const TotalsLine(quantity: 1, price: '1', vatRate: '', weightKg: '0'),
        ],
      ),
      'a malformed line without a price': () => totals(
        lines: [const TotalsLine(quantity: -1, price: null, weightKg: '0')],
      ),
    };
    for (final MapEntry(:key, :value) in cases.entries) {
      test('totals throw on $key', () {
        expect(value, throwsRangeError);
      });
    }

    for (final today in ['2026-13-01', '2026-11-31', '0050-01-01', 'today']) {
      test('the window throws on today $today', () {
        expect(() => deliveryWindow(today), throwsRangeError);
        expect(
          () => checkDeliveryDate('2026-11-20', today, const []),
          throwsRangeError,
        );
      });
    }
  });

  group('currencyDigits', () {
    const cases = {'PLN': 2, 'EUR': 2, 'JPY': 0, 'KWD': 3, 'CLF': 4, 'ZZZ': 2};
    for (final MapEntry(:key, :value) in cases.entries) {
      test('$key has $value', () => expect(currencyDigits(key), value));
    }
  });
}
