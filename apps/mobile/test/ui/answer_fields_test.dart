import 'package:flutter/cupertino.dart' show CupertinoDatePicker;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/ui/widgets/choice_chips.dart';
import 'package:sfa/ui/widgets/date_fields.dart';
import 'package:sfa/ui/widgets/number_field.dart';
import 'package:sfa/ui/widgets/text_answer_field.dart';
import 'package:sfa/l10n/language.dart';

/// Widget tests of the answer fields of RFC-4 «Поля по типам вопросов» (task 2.12). Each field
/// runs inside [_Answer], which feeds the saved value back like the visit database does.
void main() {
  Future<_AnswerState> show<T>(
    WidgetTester tester,
    Widget Function(T? value, ValueChanged<T?> onChanged) build, {
    T? initial,
    TargetPlatform platform = TargetPlatform.android,
  }) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light().copyWith(platform: platform),
        home: Scaffold(
          body: Padding(
            padding: const EdgeInsets.all(SfaSpacing.l),
            child: _Answer<T>(initial: initial, build: build),
          ),
        ),
      ),
    );
    return tester.state<_AnswerState>(find.byType(_Answer<T>));
  }

  group('NumberField', () {
    testWidgets('digits with the region separator give a JSON number', (
      tester,
    ) async {
      tester.platformDispatcher.localeTestValue = const Locale('pl', 'PL');
      addTearDown(tester.platformDispatcher.clearLocaleTestValue);
      final answer = await show<num>(
        tester,
        (v, on) => NumberField(value: v, unit: 'kg', onChanged: on),
      );

      expect(find.text('kg'), findsOneWidget);
      final field = tester.widget<TextField>(find.byType(TextField));
      expect(
        field.keyboardType,
        const TextInputType.numberWithOptions(decimal: true, signed: true),
      );
      await tester.enterText(find.byType(TextField), '12,5');
      expect(answer.values.last, 12.5);
      // A letter is not typed.
      await tester.enterText(find.byType(TextField), '12a');
      expect(answer.values.last, 12);
      await tester.enterText(find.byType(TextField), '');
      expect(answer.values.last, isNull);
      // Too many digits for a double: no answer instead of Infinity.
      await tester.enterText(find.byType(TextField), '9' * 400);
      expect(answer.values.last, isNull);
    });

    testWidgets('a saved value is shown with the region separator', (
      tester,
    ) async {
      tester.platformDispatcher.localeTestValue = const Locale('pl', 'PL');
      addTearDown(tester.platformDispatcher.clearLocaleTestValue);
      await show<num>(
        tester,
        (v, on) => NumberField(value: v, onChanged: on),
        initial: 2.25,
      );
      expect(find.text('2,25'), findsOneWidget);
    });

    testWidgets('whole numbers get −/+ within min and max', (tester) async {
      final answer = await show<num>(
        tester,
        (v, on) =>
            NumberField(value: v, integer: true, min: 0, max: 2, onChanged: on),
      );
      final field = tester.widget<TextField>(find.byType(TextField));
      expect(field.keyboardType, const TextInputType.numberWithOptions());

      await tester.tap(find.byKey(const Key('number.minus')));
      await tester.pump();
      expect(answer.values.last, 0);
      for (var i = 0; i < 3; i++) {
        await tester.tap(find.byKey(const Key('number.plus')));
        await tester.pump();
      }
      expect(answer.values, [0, 1, 2, 2]);
      expect(find.text('2'), findsOneWidget);
      // No separator in a whole number.
      await tester.enterText(find.byType(TextField), '1,5');
      expect(answer.values.last, 1);
      expect(
        tester.getSize(find.byKey(const Key('number.plus'))).height,
        greaterThanOrEqualTo(SfaSize.minTouchTarget),
      );
    });

    testWidgets('typing is not overwritten by the saved value', (tester) async {
      final answer = await show<num>(
        tester,
        (v, on) => NumberField(value: v, onChanged: on),
      );
      await tester.enterText(find.byType(TextField), '12.');
      await tester.pump();
      expect(answer.values.last, 12);
      expect(find.text('12.'), findsOneWidget);
    });
  });

  group('MoneyField', () {
    testWidgets('a decimal string with the project currency', (tester) async {
      tester.platformDispatcher.localeTestValue = const Locale('de', 'DE');
      addTearDown(tester.platformDispatcher.clearLocaleTestValue);
      final answer = await show<String>(
        tester,
        (v, on) => MoneyField(value: v, currency: 'PLN', onChanged: on),
      );

      expect(find.text('PLN'), findsOneWidget);
      await tester.enterText(find.byType(TextField), '0012,50');
      expect(answer.values.last, '12.50');
      // A minus is not typed when the question allows no negative amount.
      await tester.enterText(find.byType(TextField), '-3');
      expect(answer.values.last, isNull);
      final field = tester.widget<TextField>(find.byType(TextField));
      expect(
        field.keyboardType,
        const TextInputType.numberWithOptions(decimal: true),
      );
    });

    testWidgets('a saved amount comes back with the region separator', (
      tester,
    ) async {
      tester.platformDispatcher.localeTestValue = const Locale('de', 'DE');
      addTearDown(tester.platformDispatcher.clearLocaleTestValue);
      await show<String>(
        tester,
        (v, on) => MoneyField(value: v, currency: 'EUR', onChanged: on),
        initial: '4.90',
      );
      expect(find.text('4,90'), findsOneWidget);
    });
  });

  test('canonicalDecimal', () {
    expect(canonicalDecimal(''), isNull);
    expect(canonicalDecimal('-'), isNull);
    expect(canonicalDecimal(','), isNull);
    expect(canonicalDecimal('12,'), '12');
    expect(canonicalDecimal(',5'), '0.5');
    expect(canonicalDecimal('-0012.50'), '-12.50');
    expect(canonicalDecimal('-0'), '0');
    expect(canonicalDecimal('-0,00'), '0.00');
    expect(canonicalDecimal('-0,5'), '-0.5');
    expect(canonicalDecimal('1.2.3'), isNull);
  });

  group('TextAnswerField', () {
    testWidgets('grows to 5 lines, counts characters, cleared is null', (
      tester,
    ) async {
      final answer = await show<String>(
        tester,
        (v, on) => TextAnswerField(
          value: v,
          multiline: true,
          maxLength: 5,
          onChanged: on,
        ),
      );
      final field = tester.widget<TextField>(find.byType(TextField));
      expect((field.minLines, field.maxLines), (1, 5));

      await tester.enterText(find.byType(TextField), 'too long');
      await tester.pump();
      // Not cut: the validator says it is too long.
      expect(answer.values.last, 'too long');
      expect(find.text('8/5'), findsOneWidget);
      await tester.enterText(find.byType(TextField), '');
      expect(answer.values.last, isNull);
    });

    testWidgets('one line by default; shows a saved value when not typing', (
      tester,
    ) async {
      final answer = await show<String>(
        tester,
        (v, on) => TextAnswerField(value: v, onChanged: on),
        initial: 'saved',
      );
      expect(tester.widget<TextField>(find.byType(TextField)).maxLines, 1);
      expect(find.text('saved'), findsOneWidget);
      answer.set('from sync');
      await tester.pump();
      expect(find.text('from sync'), findsOneWidget);
    });
  });

  group('ChoiceChips', () {
    final few = [
      for (final k in ['a', 'b', 'c']) (key: k, label: 'Option $k'),
    ];
    final many = [for (var i = 1; i <= 7; i++) (key: 'k$i', label: 'Brand $i')];

    testWidgets('up to 5 options are chips; a second tap clears a select', (
      tester,
    ) async {
      final answer = await show<List<String>>(
        tester,
        (v, on) =>
            ChoiceChips(options: few, selected: v ?? const [], onChanged: on),
      );
      expect(find.byType(FilterChip), findsNWidgets(3));
      expect(find.byKey(const Key('choice.count')), findsNothing);

      await tester.tap(find.byKey(const Key('choice.b')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('choice.c')));
      await tester.pump();
      expect(answer.values, [
        ['b'],
        ['c'],
      ]);
      await tester.tap(find.byKey(const Key('choice.c')));
      await tester.pump();
      expect(answer.values.last, isEmpty);
      expect(
        tester.getSize(find.byKey(const Key('choice.a'))).height,
        greaterThanOrEqualTo(SfaSize.minTouchTarget),
      );
    });

    testWidgets('a multiselect keeps the option order and counts', (
      tester,
    ) async {
      final answer = await show<List<String>>(
        tester,
        (v, on) => ChoiceChips(
          options: few,
          multiple: true,
          selected: v ?? const [],
          onChanged: on,
        ),
      );
      await tester.tap(find.byKey(const Key('choice.c')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('choice.a')));
      await tester.pump();
      expect(answer.values.last, ['a', 'c']);
      expect(find.text('2 selected'), findsOneWidget);
      await tester.tap(find.byKey(const Key('choice.a')));
      await tester.pump();
      expect(answer.values.last, ['c']);
    });

    testWidgets('more than 5 options: a bottom sheet with search', (
      tester,
    ) async {
      final answer = await show<List<String>>(
        tester,
        (v, on) =>
            ChoiceChips(options: many, selected: v ?? const [], onChanged: on),
      );
      expect(find.byType(FilterChip), findsNothing);
      expect(find.text('Choose'), findsOneWidget);

      await tester.tap(find.byKey(const Key('choice.open')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('choice.search')), 'nd 6');
      await tester.pump();
      expect(find.byKey(const Key('choice.k1')), findsNothing);
      await tester.tap(find.byKey(const Key('choice.k6')));
      await tester.pumpAndSettle();

      expect(answer.values.last, ['k6']);
      expect(find.text('Brand 6'), findsOneWidget);

      await tester.tap(find.byKey(const Key('choice.open')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('choice.search')), 'zzz');
      await tester.pump();
      expect(find.text('Nothing found'), findsOneWidget);
    });

    testWidgets('a multiselect sheet is confirmed with «Done»', (tester) async {
      final answer = await show<List<String>>(
        tester,
        (v, on) => ChoiceChips(
          options: many,
          multiple: true,
          selected: v ?? const [],
          onChanged: on,
        ),
      );
      await tester.tap(find.byKey(const Key('choice.open')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('choice.k2')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('choice.k5')));
      await tester.pump();
      expect(answer.values, isEmpty);
      expect(find.text('Done · 2 selected'), findsOneWidget);
      await tester.tap(find.byKey(const Key('choice.done')));
      await tester.pumpAndSettle();

      expect(answer.values.last, ['k2', 'k5']);
      expect(find.text('Brand 2, Brand 5'), findsOneWidget);
      expect(find.text('2 selected'), findsOneWidget);
    });
  });

  group('DateField', () {
    final first = DateTime(2026, 10, 11);
    final last = DateTime(2026, 10, 18);

    testWidgets('Android: the Material picker within the bounds', (
      tester,
    ) async {
      final answer = await show<String>(
        tester,
        (v, on) => DateField(
          value: v,
          first: first,
          last: last,
          initial: last,
          onChanged: on,
        ),
      );
      await tester.tap(find.byKey(const Key('date.open')));
      await tester.pumpAndSettle();
      expect(find.byType(DatePickerDialog), findsOneWidget);
      // Days outside the bounds cannot be picked.
      await tester.tap(find.text('10'));
      await tester.pump();
      await tester.tap(find.text('15'));
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();

      expect(answer.values, ['2026-10-15']);
      expect(find.text('Oct 15, 2026'), findsOneWidget);
      await tester.tap(find.byKey(const Key('date.clear')));
      await tester.pump();
      expect(answer.values.last, isNull);
      expect(find.byKey(const Key('date.clear')), findsNothing);
    });

    testWidgets('iOS: the Cupertino wheel in a bottom panel', (tester) async {
      final answer = await show<String>(
        tester,
        (v, on) => DateField(
          value: v,
          first: first,
          last: last,
          initial: last,
          onChanged: on,
        ),
        platform: TargetPlatform.iOS,
      );
      await tester.tap(find.byKey(const Key('date.open')));
      await tester.pumpAndSettle();
      expect(find.byType(CupertinoDatePicker), findsOneWidget);
      expect(find.byType(DatePickerDialog), findsNothing);

      await tester.tap(find.byKey(const Key('date.done')));
      await tester.pumpAndSettle();
      expect(answer.values, ['2026-10-18']);

      await tester.tap(find.byKey(const Key('date.open')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('date.cancel')));
      await tester.pumpAndSettle();
      expect(answer.values, ['2026-10-18']);
    });
  });

  group('DateRangeField', () {
    final first = DateTime(2026, 9, 18);
    final last = DateTime(2026, 12, 31);

    testWidgets('Android: one range picker for «From» and «To»', (
      tester,
    ) async {
      final answer = await show<({String from, String to})>(
        tester,
        (v, on) => DateRangeField(
          from: v?.from,
          to: v?.to,
          first: first,
          last: last,
          initial: DateTime(2026, 10, 18),
          onChanged: on,
        ),
      );
      expect(find.text('From'), findsOneWidget);
      expect(find.text('To'), findsOneWidget);
      await tester.tap(find.byKey(const Key('date.to')));
      await tester.pumpAndSettle();
      expect(find.byType(DateRangePickerDialog), findsOneWidget);
      await tester.tap(find.text('Save'));
      await tester.pumpAndSettle();

      expect(answer.values.single, (from: '2026-10-18', to: '2026-10-18'));
      await tester.tap(find.byKey(const Key('date.clear')));
      await tester.pump();
      expect(answer.values.last, isNull);
    });

    testWidgets('iOS: one wheel, «From» / «To» switch the end it sets', (
      tester,
    ) async {
      final answer = await show<({String from, String to})>(
        tester,
        (v, on) => DateRangeField(
          from: v?.from,
          to: v?.to,
          first: first,
          last: last,
          initial: DateTime(2026, 10, 18),
          onChanged: on,
        ),
        initial: (from: '2026-10-01', to: '2026-10-05'),
        platform: TargetPlatform.iOS,
      );
      await tester.tap(find.byKey(const Key('date.from')));
      await tester.pumpAndSettle();
      expect(find.byType(CupertinoDatePicker), findsOneWidget);
      await tester.tap(
        find.descendant(
          of: find.byKey(const Key('date.end')),
          matching: find.text('To'),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('date.done')));
      await tester.pumpAndSettle();

      expect(answer.values.single, (from: '2026-10-01', to: '2026-10-05'));
    });
  });
}

/// Holds an answer like the visit database: what [build]'s field reports comes back as its value.
class _Answer<T> extends StatefulWidget {
  const _Answer({required this.initial, required this.build});

  final T? initial;
  final Widget Function(T? value, ValueChanged<T?> onChanged) build;

  @override
  State<_Answer<T>> createState() => _AnswerState<T>();
}

class _AnswerState<T> extends State<_Answer<T>> {
  late T? _value = widget.initial;

  /// Every value the field reported, in order.
  final List<T?> values = [];

  void set(Object? value) => setState(() => _value = value as T?);

  @override
  Widget build(BuildContext context) => widget.build(_value, (v) {
    values.add(v);
    setState(() => _value = v);
  });
}
