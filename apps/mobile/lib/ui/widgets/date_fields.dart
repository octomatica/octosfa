import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../../l10n/language.dart';
import '../tokens/tokens.dart';

/// `YYYY-MM-DD` of the calendar date of [d].
String isoDay(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-'
    '${d.month.toString().padLeft(2, '0')}-'
    '${d.day.toString().padLeft(2, '0')}';

DateTime? _parse(String? iso) {
  if (iso == null) return null;
  final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(iso);
  return m == null
      ? null
      : DateTime(int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!));
}

DateTime _clamp(DateTime d, DateTime first, DateTime last) =>
    d.isBefore(first) ? first : (d.isAfter(last) ? last : d);

bool _cupertino(BuildContext context) => switch (Theme.of(context).platform) {
  TargetPlatform.iOS || TargetPlatform.macOS => true,
  _ => false,
};

/// Answer to a `date` question (RFC-4): a field that opens the platform picker — Material on
/// Android, the Cupertino wheel in a bottom panel on iOS — within [first]…[last]. [value] is
/// `YYYY-MM-DD`; «Clear» gives null.
class DateField extends StatelessWidget {
  const DateField({
    super.key,
    required this.value,
    required this.first,
    required this.last,
    required this.initial,
    required this.onChanged,
  });

  final String? value;
  final DateTime first;
  final DateTime last;

  /// Where the picker opens without an answer: the visit date.
  final DateTime initial;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    final day = _parse(value);
    return Row(
      children: [
        Expanded(
          child: _DateButton(
            key: const Key('date.open'),
            label: context.l10n.dateLabel,
            day: day,
            onPressed: () => _pick(context, day),
          ),
        ),
        if (value != null) _Clear(onPressed: () => onChanged(null)),
      ],
    );
  }

  Future<void> _pick(BuildContext context, DateTime? day) async {
    final start = _clamp(day ?? initial, first, last);
    final picked = _cupertino(context)
        ? await _wheel(context, start, first, last)
        : await showDatePicker(
            context: context,
            initialDate: start,
            firstDate: first,
            lastDate: last,
          );
    if (picked != null) onChanged(isoDay(picked));
  }
}

/// Answer to a `daterange` question (RFC-4): «From» and «To» in one row and one picker for the
/// period. [from] and [to] are `YYYY-MM-DD`, both or neither; «Clear» gives null.
class DateRangeField extends StatelessWidget {
  const DateRangeField({
    super.key,
    required this.from,
    required this.to,
    required this.first,
    required this.last,
    required this.initial,
    required this.onChanged,
  });

  final String? from;
  final String? to;
  final DateTime first;
  final DateTime last;
  final DateTime initial;
  final void Function(({String from, String to})? period) onChanged;

  @override
  Widget build(BuildContext context) {
    final f = _parse(from);
    final t = _parse(to);
    return Row(
      children: [
        Expanded(
          child: _DateButton(
            key: const Key('date.from'),
            label: context.l10n.dateFrom,
            day: f,
            onPressed: () => _pick(context, f, t, editTo: false),
          ),
        ),
        const SizedBox(width: SfaSpacing.s),
        Expanded(
          child: _DateButton(
            key: const Key('date.to'),
            label: context.l10n.dateTo,
            day: t,
            onPressed: () => _pick(context, f, t, editTo: true),
          ),
        ),
        if (from != null || to != null)
          _Clear(onPressed: () => onChanged(null)),
      ],
    );
  }

  Future<void> _pick(
    BuildContext context,
    DateTime? from,
    DateTime? to, {
    required bool editTo,
  }) async {
    final start = _clamp(from ?? initial, first, last);
    final end = _clamp(to ?? start, start, last);
    final DateTimeRange? picked = _cupertino(context)
        ? await _rangeWheel(context, start, end, first, last, editTo: editTo)
        : await showDateRangePicker(
            context: context,
            initialDateRange: DateTimeRange(start: start, end: end),
            firstDate: first,
            lastDate: last,
          );
    if (picked != null) {
      onChanged((from: isoDay(picked.start), to: isoDay(picked.end)));
    }
  }
}

class _DateButton extends StatelessWidget {
  const _DateButton({
    super.key,
    required this.label,
    required this.day,
    required this.onPressed,
  });

  final String label;
  final DateTime? day;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final day = this.day;
    return OutlinedButton.icon(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(SfaSize.listRow),
        alignment: Alignment.centerLeft,
      ),
      onPressed: onPressed,
      icon: const Icon(Icons.calendar_today, size: SfaSize.iconSmall),
      label: Text(
        day == null
            ? label
            : MaterialLocalizations.of(context).formatShortDate(day),
        semanticsLabel: day == null
            ? context.l10n.dateNotSet(label)
            : context.l10n.dateSet(
                label,
                MaterialLocalizations.of(context).formatFullDate(day),
              ),
      ),
    );
  }
}

class _Clear extends StatelessWidget {
  const _Clear({required this.onPressed});

  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => IconButton(
    key: const Key('date.clear'),
    tooltip: context.l10n.clear,
    onPressed: onPressed,
    icon: const Icon(Icons.close),
  );
}

/// The bottom panel of the iOS pickers: «Cancel», a title, «Done» over [child].
Widget _panel(
  BuildContext context, {
  required Widget child,
  required VoidCallback onDone,
  Widget? title,
}) => Container(
  height: SfaSize.pickerPanel,
  padding: const EdgeInsets.only(top: SfaSpacing.s),
  color: SfaColors.of(context).surface,
  child: SafeArea(
    top: false,
    child: Column(
      children: [
        Row(
          children: [
            CupertinoButton(
              key: const Key('date.cancel'),
              onPressed: () => Navigator.of(context).pop(),
              child: Text(context.l10n.cancel),
            ),
            Expanded(child: Center(child: title)),
            CupertinoButton(
              key: const Key('date.done'),
              onPressed: onDone,
              child: Text(context.l10n.done),
            ),
          ],
        ),
        Expanded(child: child),
      ],
    ),
  ),
);

Future<DateTime?> _wheel(
  BuildContext context,
  DateTime start,
  DateTime first,
  DateTime last,
) {
  var day = start;
  return showCupertinoModalPopup<DateTime>(
    context: context,
    builder: (sheet) => _panel(
      sheet,
      onDone: () => Navigator.of(sheet).pop(day),
      child: CupertinoDatePicker(
        mode: CupertinoDatePickerMode.date,
        initialDateTime: start,
        minimumDate: first,
        maximumDate: last,
        onDateTimeChanged: (d) => day = DateUtils.dateOnly(d),
      ),
    ),
  );
}

Future<DateTimeRange?> _rangeWheel(
  BuildContext context,
  DateTime start,
  DateTime end,
  DateTime first,
  DateTime last, {
  required bool editTo,
}) => showCupertinoModalPopup<DateTimeRange>(
  context: context,
  builder: (sheet) => _RangeWheel(
    start: start,
    end: end,
    first: first,
    last: last,
    editTo: editTo,
  ),
);

/// The period on iOS: «From» / «To» switch which end the one wheel sets; the other end follows
/// so that the start is never after the end.
class _RangeWheel extends StatefulWidget {
  const _RangeWheel({
    required this.start,
    required this.end,
    required this.first,
    required this.last,
    required this.editTo,
  });

  final DateTime start;
  final DateTime end;
  final DateTime first;
  final DateTime last;
  final bool editTo;

  @override
  State<_RangeWheel> createState() => _RangeWheelState();
}

class _RangeWheelState extends State<_RangeWheel> {
  late var _start = widget.start;
  late var _end = widget.end;
  late var _editTo = widget.editTo;

  @override
  Widget build(BuildContext context) => _panel(
    context,
    onDone: () =>
        Navigator.of(context).pop(DateTimeRange(start: _start, end: _end)),
    title: CupertinoSlidingSegmentedControl<bool>(
      key: const Key('date.end'),
      groupValue: _editTo,
      children: {
        false: Text(context.l10n.dateFrom),
        true: Text(context.l10n.dateTo),
      },
      onValueChanged: (v) => setState(() => _editTo = v ?? false),
    ),
    child: CupertinoDatePicker(
      // A new wheel for the other end: it starts at that end's date.
      key: ValueKey(_editTo),
      mode: CupertinoDatePickerMode.date,
      initialDateTime: _editTo ? _end : _start,
      minimumDate: widget.first,
      maximumDate: widget.last,
      onDateTimeChanged: (d) => setState(() {
        final day = DateUtils.dateOnly(d);
        if (_editTo) {
          _end = day;
          if (_start.isAfter(day)) _start = day;
        } else {
          _start = day;
          if (_end.isBefore(day)) _end = day;
        }
      }),
    ),
  );
}
