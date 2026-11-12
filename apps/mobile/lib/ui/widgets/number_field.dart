import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';

import '../../l10n/language.dart';
import '../tokens/tokens.dart';
import 'keyboard_scope.dart';

/// The decimal separator of the language chosen in the app, or with «System» of the phone's region
/// (`,` in Poland, `.` in the UK; ADR-0094 p. 9). The fields accept both: some keyboards offer only
/// one.
String decimalSeparator(BuildContext context) {
  final chosen = LanguageScope.maybeOf(context)?.value.locale;
  final locale = (chosen ?? View.of(context).platformDispatcher.locale)
      .toLanguageTag();
  final name = Intl.verifiedLocale(
    locale.replaceAll('-', '_'),
    NumberFormat.localeExists,
    onFailure: (_) => 'en',
  );
  return NumberFormat.decimalPattern(name).symbols.DECIMAL_SEP;
}

/// Answer to a `number` question (RFC-4 «Поля по типам вопросов»): a field with the digit
/// keyboard and, for whole numbers (facings), −/+ buttons. [value] is the JSON number; a cleared
/// field gives null.
class NumberField extends StatelessWidget {
  const NumberField({
    super.key,
    required this.value,
    required this.onChanged,
    this.integer = false,
    this.min,
    this.max,
    this.unit,
  });

  final num? value;
  final ValueChanged<num?> onChanged;
  final bool integer;
  final num? min;
  final num? max;
  final String? unit;

  @override
  Widget build(BuildContext context) {
    final min = this.min;
    final max = this.max;
    num clamp(num n) {
      if (min != null && n < min) return min;
      if (max != null && n > max) return max;
      return n;
    }

    final v = value;
    final field = _DecimalField(
      text: v == null ? null : _numberText(v),
      fractions: !integer,
      negative: min == null || min < 0,
      suffix: unit,
      numeric: true,
      // Hundreds of digits overflow a double: no answer rather than Infinity, which JSON lacks.
      onChanged: (text) {
        final n = text == null ? null : num.parse(text);
        onChanged(n != null && n.isFinite ? n : null);
      },
    );
    if (!integer) return field;
    return Row(
      children: [
        _Step(
          key: const Key('number.minus'),
          icon: SfaIcons.remove,
          label: context.l10n.numberLess,
          onPressed: () => onChanged(clamp((v ?? 0) - 1)),
        ),
        const SizedBox(width: SfaSpacing.s),
        Expanded(child: field),
        const SizedBox(width: SfaSpacing.s),
        _Step(
          key: const Key('number.plus'),
          icon: SfaIcons.add,
          label: context.l10n.numberMore,
          onPressed: () => onChanged(clamp((v ?? 0) + 1)),
        ),
      ],
    );
  }
}

/// Answer to a `money` question: the digit keyboard with the region's decimal separator and the
/// project currency on the right. [value] is the decimal string of the contract (`"12.50"`).
class MoneyField extends StatelessWidget {
  const MoneyField({
    super.key,
    required this.value,
    required this.currency,
    required this.onChanged,
    this.negative = false,
  });

  final String? value;
  final String currency;
  final ValueChanged<String?> onChanged;

  /// The question allows amounts below zero.
  final bool negative;

  @override
  Widget build(BuildContext context) => _DecimalField(
    text: value,
    fractions: true,
    negative: negative,
    suffix: currency,
    onChanged: onChanged,
  );
}

class _Step extends StatelessWidget {
  const _Step({
    super.key,
    required this.icon,
    required this.label,
    required this.onPressed,
  });

  final IconData icon;
  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => IconButton.outlined(
    tooltip: label,
    constraints: const BoxConstraints.tightFor(
      width: SfaSize.button,
      height: SfaSize.button,
    ),
    // The field shows the stepped value only while the worker is not typing in it.
    onPressed: () {
      FocusManager.instance.primaryFocus?.unfocus();
      onPressed();
    },
    icon: Icon(icon),
  );
}

String _numberText(num n) =>
    n is double && n % 1 == 0 && n.abs() < 1e15 ? '${n.toInt()}' : '$n';

/// A number typed with either separator in the canonical form of the contract: `-12.5` from
/// `-012,5`. Null when nothing is typed yet (empty, `-`, `,`).
String? canonicalDecimal(String typed) {
  final m = RegExp(r'^(-?)([0-9]*)(?:[.,]([0-9]*))?$').firstMatch(typed);
  if (m == null) return null;
  final whole = m[2]!.replaceFirst(RegExp('^0+(?=[0-9])'), '');
  final fraction = m[3] ?? '';
  if (whole.isEmpty && fraction.isEmpty) return null;
  final number =
      '${whole.isEmpty ? '0' : whole}'
      '${fraction.isEmpty ? '' : '.$fraction'}';
  return number == '0' || RegExp(r'^0\.0*$').hasMatch(number)
      ? number
      : '${m[1]}$number';
}

/// The field under [NumberField] and [MoneyField]: what is typed stays as typed (`12,` while the
/// worker goes on), and each change gives the canonical value at once (RFC-4 principle 2).
class _DecimalField extends StatefulWidget {
  const _DecimalField({
    required this.text,
    required this.fractions,
    required this.negative,
    required this.onChanged,
    this.suffix,
    this.numeric = false,
  });

  /// The canonical value, `.` as the separator.
  final String? text;

  /// The answer is a JSON number: `12.50` and `12.5` are the same one. A money answer is its
  /// string.
  final bool numeric;
  final bool fractions;
  final bool negative;
  final String? suffix;
  final ValueChanged<String?> onChanged;

  @override
  State<_DecimalField> createState() => _DecimalFieldState();
}

class _DecimalFieldState extends State<_DecimalField> {
  final _controller = TextEditingController();
  final _focus = FocusNode();
  String? _separator;

  @override
  void initState() {
    super.initState();
    _focus.addListener(() => _show(widget.text));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _separator = decimalSeparator(context);
    _show(widget.text);
  }

  @override
  void didUpdateWidget(_DecimalField old) {
    super.didUpdateWidget(old);
    _show(widget.text);
  }

  bool _same(String? a, String? b) =>
      a == b ||
      (widget.numeric &&
          a != null &&
          b != null &&
          num.parse(a) == num.parse(b));

  /// Shows [value] unless the field already says it (`12,` and `12` are the same answer) or the
  /// worker is typing: each key is saved at once, and an older save coming back must not
  /// overwrite newer digits.
  void _show(String? value) {
    if (_focus.hasFocus) return;
    if (_same(canonicalDecimal(_controller.text), value)) return;
    final text = value?.replaceFirst('.', _separator!) ?? '';
    _controller.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }

  @override
  void dispose() {
    _focus.dispose();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
    controller: _controller,
    focusNode: _focus,
    keyboardType: TextInputType.numberWithOptions(
      decimal: widget.fractions,
      signed: widget.negative,
    ),
    inputFormatters: [
      FilteringTextInputFormatter.allow(
        RegExp(
          '^${widget.negative ? '-?' : ''}[0-9]*'
          '${widget.fractions ? r'([.,][0-9]*)?' : ''}',
        ),
      ),
    ],
    textAlign: TextAlign.end,
    onTapOutside: dismissKeyboardOnTapOutside,
    style: Theme.of(context).textTheme.bodyLarge,
    decoration: InputDecoration(
      border: const OutlineInputBorder(),
      suffixText: widget.suffix,
    ),
    onChanged: (text) {
      final value = canonicalDecimal(text);
      if (!_same(value, widget.text)) widget.onChanged(value);
    },
  );
}
