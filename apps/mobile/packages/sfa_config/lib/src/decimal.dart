// Decimals compare exactly (RFC-2, semantics 5): a JSON number by its shortest decimal form, a
// string in the format of `Decimal` of the contract. Normalized to digits without leading and
// trailing zeros and the position of the decimal point in them.
typedef Decimal = ({bool negative, String digits, int point});

const _maxSafeInteger = 9007199254740991;

final decimalString = RegExp(r'^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?$');
final _numberString = RegExp(
  r'^(-?)([0-9]+)(?:\.([0-9]+))?(?:e([+-]?[0-9]+))?$',
);

Decimal? decimal(Object? value) {
  final m = switch (value) {
    final String v => decimalString.firstMatch(v),
    // JSON numbers are doubles in JS: an int beyond 2^53 is read as JS reads it.
    final int v when v.abs() > _maxSafeInteger => _numberString.firstMatch(
      v.toDouble().toString(),
    ),
    final num v when v.isFinite => _numberString.firstMatch(v.toString()),
    _ => null,
  };
  if (m == null) return null;
  final whole = m.group(2)!;
  final all = whole + (m.group(3) ?? '');
  final lead = all.length - all.replaceFirst(RegExp('^0+'), '').length;
  final digits = all.substring(lead).replaceFirst(RegExp(r'0+$'), '');
  if (digits.isEmpty) return (negative: false, digits: '', point: 0);
  return (
    negative: m.group(1) == '-',
    digits: digits,
    point:
        whole.length +
        int.parse((m.groupCount > 3 ? m.group(4) : null) ?? '0') -
        lead,
  );
}

int compareDecimals(Decimal a, Decimal b) {
  if (a.negative != b.negative) return a.negative ? -1 : 1;
  final sign = a.negative ? -1 : 1;
  if (a.digits.isEmpty || b.digits.isEmpty) {
    return a.digits == b.digits ? 0 : (a.digits.isEmpty ? -1 : 1) * sign;
  }
  if (a.point != b.point) return (a.point < b.point ? -1 : 1) * sign;
  final length = a.digits.length > b.digits.length
      ? a.digits.length
      : b.digits.length;
  final x = a.digits.padRight(length, '0');
  final y = b.digits.padRight(length, '0');
  return x.compareTo(y).sign * sign;
}
