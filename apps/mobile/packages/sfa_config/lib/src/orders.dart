// Order rules shared by the phone and the server (RFC-7 «Черновик и отправка на телефоне», ADR-0129):
// price list resolution (spec §8), contract-driven rules (§7.3), line and order totals (§11), the
// discount value (§11.3) and the delivery date window (§7.4). @sfa/config has the same functions;
// both pass the fixtures of `contracts/fixtures/orders/`.

// -----------------------------------------------------------------------------------------------
// Exact decimals: an integer of units of 10^-scale. Money never goes through doubles.

typedef _Dec = ({BigInt units, int scale});

final _decString = RegExp(r'^(0|[1-9][0-9]*)(?:\.([0-9]+))?$');

/// A non-negative decimal string (`12`, `12.50`); anything else is a programming error.
_Dec _dec(String value, String what) {
  final m = _decString.firstMatch(value);
  if (m == null) {
    throw RangeError('$what: not a non-negative decimal: $value');
  }
  final frac = m.group(2) ?? '';
  return (units: BigInt.parse(m.group(1)! + frac), scale: frac.length);
}

BigInt _pow10(int n) => BigInt.from(10).pow(n);

final _two = BigInt.two;

/// `num / den` rounded half away from zero; `num` ≥ 0, `den` > 0 (all amounts are non-negative).
BigInt _roundDiv(BigInt num, BigInt den) => (_two * num + den) ~/ (_two * den);

/// `units` × 10^-scale with exactly `scale` digits after the point.
String _fixed(BigInt units, int scale) {
  final digits = units.toString().padLeft(scale + 1, '0');
  if (scale == 0) return digits;
  final at = digits.length - scale;
  return '${digits.substring(0, at)}.${digits.substring(at)}';
}

/// The shortest form: no trailing zeros after the point, no point for a whole number.
String _shortest(_Dec d) {
  final s = _fixed(d.units, d.scale);
  return d.scale == 0 ? s : s.replaceFirst(RegExp(r'\.?0+$'), '');
}

BigInt _rescale(_Dec d, int scale) => d.units * _pow10(scale - d.scale);

// -----------------------------------------------------------------------------------------------
// Currency

// ISO 4217 minor units other than 2 (RFC-7 «Настройки проекта»: money is rounded to the digits
// of the project currency). Any other code, including an unknown one, has 2.
const _currencyDigits = <String, int>{
  'BIF': 0,
  'CLP': 0,
  'DJF': 0,
  'GNF': 0,
  'ISK': 0,
  'JPY': 0,
  'KMF': 0,
  'KRW': 0,
  'PYG': 0,
  'RWF': 0,
  'UGX': 0,
  'UYI': 0,
  'VND': 0,
  'VUV': 0,
  'XAF': 0,
  'XOF': 0,
  'XPF': 0,
  'BHD': 3,
  'IQD': 3,
  'JOD': 3,
  'KWD': 3,
  'LYD': 3,
  'OMR': 3,
  'TND': 3,
  'CLF': 4,
  'UYW': 4,
};

/// Digits after the point of the ISO 4217 currency [code].
int currencyDigits(String code) => _currencyDigits[code] ?? 2;

// -----------------------------------------------------------------------------------------------
// Price list resolution (spec §8)

/// An individual price of a contract: a SKU **or** a group → a price list
/// (RFC-7 `contract_price_rule`).
class PriceRule {
  const PriceRule({this.product, this.group, required this.priceList});

  final String? product;
  final String? group;
  final String priceList;
}

/// The price list of [product] added to the draft from the catalog, or `null`
/// (spec «NONE»): the SKU cannot be added.
///
/// [groups] are the groups the SKU is linked to directly (ancestors do not
/// count), [base] is the price list of the draft, [rules] are the individual
/// prices of the chosen contract, [pricedIn] the price lists under which the
/// SKU has a price. A rule counts only when it is the single match on its
/// level (product, then group); several matches are no match.
String? resolvePriceList({
  required String product,
  required List<String> groups,
  required String? base,
  required List<PriceRule> rules,
  required List<String> pricedIn,
}) {
  String? single(Iterable<PriceRule> matches) {
    final list = matches.toList();
    return list.length == 1 ? list.single.priceList : null;
  }

  final candidate =
      single(rules.where((r) => r.product == product)) ??
      single(rules.where((r) => r.group != null && groups.contains(r.group))) ??
      base;
  return candidate != null && pricedIn.contains(candidate) ? candidate : null;
}

// -----------------------------------------------------------------------------------------------
// Contract-driven rules (spec §7.3)

class OrderContract {
  const OrderContract({
    required this.id,
    required this.active,
    required this.priceList,
    this.warehouse,
  });

  final String id;
  final bool active;

  /// The default price list of the contract.
  final String priceList;

  /// The default warehouse of the contract, if any.
  final String? warehouse;
}

/// `noContracts` — the outlet has no active contract, the order cannot be
/// created; `contractGone` — the chosen contract is no longer among the active
/// contracts of the outlet.
enum ContractNotice { noContracts, contractGone }

/// The contract, price list and warehouse of an order draft.
class OrderHeader {
  const OrderHeader({this.contract, this.priceList, this.warehouse});

  final String? contract;
  final String? priceList;
  final String? warehouse;
}

class ContractResult extends OrderHeader {
  const ContractResult({
    super.contract,
    super.priceList,
    super.warehouse,
    this.notice,
  });

  final ContractNotice? notice;
}

/// The header after the contract rules.
///
/// Picking a contract ([select]) fills an empty price list and warehouse from
/// it; locked fields ([allowPriceListEdit], [allowWarehouseEdit] off) are
/// always taken from the contract; with a locked field and no contract the
/// first active contract of [contracts] (in the order of the picker) is
/// picked and only the locked fields follow it. A value of the contract unknown to the catalog ([priceLists],
/// [warehouses] — the active ones) never replaces the current one. Without
/// [select] — the outlet data changed or «Реквизиты» opened. Lines are not
/// touched (spec §7.3).
ContractResult applyContractRules({
  required bool allowPriceListEdit,
  required bool allowWarehouseEdit,
  required OrderHeader header,
  required List<OrderContract> contracts,
  required List<String> priceLists,
  required List<String> warehouses,
  String? select,
}) {
  final active = contracts.where((c) => c.active).toList();
  var contract = select ?? header.contract;
  var priceList = header.priceList;
  var warehouse = header.warehouse;
  ContractNotice? notice;
  final picked = select != null;

  var chosen = active.where((c) => c.id == contract).firstOrNull;
  if (contract != null && chosen == null) {
    contract = null;
    notice = ContractNotice.contractGone;
  }
  if (active.isEmpty) notice = ContractNotice.noContracts;

  final locked = !allowPriceListEdit || !allowWarehouseEdit;
  if (chosen == null && locked && active.isNotEmpty) {
    chosen = active.first;
    contract = chosen.id;
  }

  if (chosen != null) {
    final knownPriceList = priceLists.contains(chosen.priceList)
        ? chosen.priceList
        : null;
    final knownWarehouse =
        chosen.warehouse != null && warehouses.contains(chosen.warehouse)
        ? chosen.warehouse
        : null;
    if (picked) {
      priceList ??= knownPriceList;
      warehouse ??= knownWarehouse;
    }
    if (!allowPriceListEdit && knownPriceList != null) {
      priceList = knownPriceList;
    }
    if (!allowWarehouseEdit && knownWarehouse != null) {
      warehouse = knownWarehouse;
    }
  }
  return ContractResult(
    contract: contract,
    priceList: priceList,
    warehouse: warehouse,
    notice: notice,
  );
}

// -----------------------------------------------------------------------------------------------
// Totals (spec §11)

class TotalsLine {
  const TotalsLine({
    required this.quantity,
    required this.price,
    this.discount,
    this.vatRate,
    required this.weightKg,
  });

  /// Whole number of units, > 0.
  final int quantity;

  /// Catalog price of the SKU under the price list of the line, VAT included;
  /// `null` — no price.
  final String? price;

  /// Line discount, %; `null` — none.
  final String? discount;

  /// VAT rate of the SKU, %; `null` — the rate of the project.
  final String? vatRate;

  /// Weight of one unit, kg.
  final String weightKg;
}

class LineTotals {
  const LineTotals({
    required this.discountedUnit,
    required this.sum,
    required this.vat,
    required this.weightKg,
  });

  /// Unit price after both discounts, rounded to the currency.
  final String discountedUnit;
  final String sum;
  final String vat;
  final String weightKg;
}

class OrderTotals {
  const OrderTotals({
    required this.lines,
    required this.lineCount,
    required this.totalQuantity,
    required this.totalSum,
    required this.totalVat,
    required this.totalWeightKg,
  });

  /// Per input line; `null` — the line has no price («Недоступно»), it is not
  /// in the totals.
  final List<LineTotals?> lines;
  final int lineCount;
  final int totalQuantity;
  final String totalSum;
  final String totalVat;
  final String totalWeightKg;
}

// JS numbers above 2^53 are not integers there: @sfa/config rejects them too.
const _maxSafeInteger = 9007199254740991;

/// Line and order totals in [currency] (ISO 4217) with the project [vatRate]
/// and [orderDiscount] (`null` — none).
///
/// Discounts go one after another, the discounted unit price is rounded half
/// away from zero to the currency and multiplied by the quantity; VAT is
/// extracted from each line sum (`sum × rate / (100 + rate)`, exact) and
/// rounded per line; order VAT is the sum of line VATs.
OrderTotals orderTotals({
  required String currency,
  required String vatRate,
  required String? orderDiscount,
  required List<TotalsLine> lines,
}) {
  final digits = currencyDigits(currency);
  final orderOff = _discountFactor(orderDiscount, 'orderDiscount');
  final projectRate = _dec(vatRate, 'vatRate');
  var lineCount = 0;
  var totalQuantity = 0;
  var totalSum = BigInt.zero;
  var totalVat = BigInt.zero;
  _Dec totalWeight = (units: BigInt.zero, scale: 0);
  final result = <LineTotals?>[];
  for (final line in lines) {
    if (line.quantity <= 0 || line.quantity > _maxSafeInteger) {
      throw RangeError('quantity: not a whole number > 0: ${line.quantity}');
    }
    final weight = _dec(line.weightKg, 'weightKg');
    final lineOff = _discountFactor(line.discount, 'discount');
    final rate = line.vatRate == null
        ? projectRate
        : _dec(line.vatRate!, 'vatRate');
    if (line.price == null) {
      result.add(null);
      continue;
    }
    final price = _dec(line.price!, 'price');
    final quantity = BigInt.from(line.quantity);
    final unit = _roundDiv(
      price.units * orderOff.num * lineOff.num * _pow10(digits),
      _pow10(price.scale) * orderOff.den * lineOff.den,
    );
    final sum = unit * quantity;
    final vat = _roundDiv(
      sum * rate.units,
      BigInt.from(100) * _pow10(rate.scale) + rate.units,
    );
    final _Dec lineWeight = (
      units: weight.units * quantity,
      scale: weight.scale,
    );
    lineCount += 1;
    totalQuantity += line.quantity;
    totalSum += sum;
    totalVat += vat;
    final scale = totalWeight.scale > lineWeight.scale
        ? totalWeight.scale
        : lineWeight.scale;
    totalWeight = (
      units: _rescale(totalWeight, scale) + _rescale(lineWeight, scale),
      scale: scale,
    );
    result.add(
      LineTotals(
        discountedUnit: _fixed(unit, digits),
        sum: _fixed(sum, digits),
        vat: _fixed(vat, digits),
        weightKg: _shortest(lineWeight),
      ),
    );
  }
  return OrderTotals(
    lines: result,
    lineCount: lineCount,
    totalQuantity: totalQuantity,
    totalSum: _fixed(totalSum, digits),
    totalVat: _fixed(totalVat, digits),
    totalWeightKg: _shortest(totalWeight),
  );
}

/// `(100 − discount) / 100` as a fraction.
({BigInt num, BigInt den}) _discountFactor(String? discount, String what) {
  if (discount == null) return (num: BigInt.one, den: BigInt.one);
  final d = _dec(discount, what);
  final hundred = BigInt.from(100) * _pow10(d.scale);
  if (d.units > hundred) throw RangeError('$what: over 100: $discount');
  return (num: hundred - d.units, den: hundred);
}

// -----------------------------------------------------------------------------------------------
// Discount value (spec §11.3)

final _discountInput = RegExp(r'^([0-9]{1,2})(?:[.,]([0-9]+))?$');

/// A discount as typed by the staff member: 0–99 in steps of 0.5, «,» or «.»
/// as the separator.
///
/// Returns `(valid: true, value: …)` with the canonical form (`7.5`, `10`);
/// empty or 0 is no discount (`value` null): it is not stored and not sent.
/// Invalid — the message «Укажите скидку от 0 до 99 с шагом 0,5%».
({bool valid, String? value}) parseDiscount(String input) {
  const invalid = (valid: false, value: null);
  final text = input.replaceAll(RegExp(r'^[ \t\n\r]+|[ \t\n\r]+$'), '');
  if (text.isEmpty) return (valid: true, value: null);
  final m = _discountInput.firstMatch(text);
  if (m == null) return invalid;
  final fraction = (m.group(2) ?? '').replaceFirst(RegExp(r'0+$'), '');
  if (fraction.isNotEmpty && fraction != '5') return invalid;
  final units = int.parse(m.group(1)!);
  if (units == 99 && fraction.isNotEmpty) return invalid;
  if (units == 0 && fraction.isEmpty) return (valid: true, value: null);
  return (valid: true, value: fraction.isEmpty ? '$units' : '$units.5');
}

// -----------------------------------------------------------------------------------------------
// Delivery date (spec §7.4, ADR-0127 п. 6)

final _isoDate = RegExp(r'^([1-9][0-9]{3})-([0-9]{2})-([0-9]{2})$');

DateTime _day(String date) {
  final m = _isoDate.firstMatch(date);
  if (m == null) throw RangeError('not a date YYYY-MM-DD: $date');
  final day = DateTime.utc(
    int.parse(m.group(1)!),
    int.parse(m.group(2)!),
    int.parse(m.group(3)!),
  );
  if (_dateOf(day) != date) throw RangeError('not an existing date: $date');
  return day;
}

String _dateOf(DateTime day) => day.toIso8601String().substring(0, 10);

/// The days a delivery date may take: from tomorrow to today + 365 days.
const deliveryDaysAhead = 365;

/// The delivery date window for [today] of the project (`YYYY-MM-DD` in the
/// zone of the project, not of the phone — ADR-0127 п. 6; the app gets it
/// with `localDate`).
({String earliest, String latest}) deliveryWindow(String today) {
  final day = _day(today);
  return (
    earliest: _dateOf(day.add(const Duration(days: 1))),
    latest: _dateOf(day.add(const Duration(days: deliveryDaysAhead))),
  );
}

/// Why a date cannot be the delivery date (server codes of RFC-7 «Приём
/// заказа на сервере»).
enum DeliveryDateIssue {
  /// Not a date `YYYY-MM-DD`.
  invalid,

  /// Today or earlier.
  notFuture,

  /// Beyond today + 365 days.
  tooLate,

  /// A closed day of the outlet (exact dates, not weekdays).
  closed,
}

/// Why [date] cannot be the delivery date, or `null` when it can.
DeliveryDateIssue? checkDeliveryDate(
  String date,
  String today,
  List<String> closedDays,
) {
  final DateTime day;
  try {
    day = _day(date);
  } on RangeError {
    return DeliveryDateIssue.invalid;
  }
  final now = _day(today);
  if (!day.isAfter(now)) return DeliveryDateIssue.notFuture;
  if (day.isAfter(now.add(const Duration(days: deliveryDaysAhead)))) {
    return DeliveryDateIssue.tooLate;
  }
  if (closedDays.contains(date)) return DeliveryDateIssue.closed;
  return null;
}
