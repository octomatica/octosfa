import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/ui/widgets/keyboard_scope.dart';
import 'package:sfa/ui/widgets/number_field.dart';
import 'package:sfa/ui/widgets/text_answer_field.dart';

/// Task #281: tap outside closes the keyboard; over it, at number and multiline fields, a bar
/// with ↑/↓ and «Готово» (RFC-4 principle 6).
void main() {
  /// A screen of [rows] rows of height [height], each with a number field (key `row.$i`), then a
  /// multiline `note`; [leading] puts a single-line text field and a line of text before them.
  Future<void> show(
    WidgetTester tester, {
    int rows = 3,
    double height = 80,
    bool leading = false,
  }) async {
    tester.view.physicalSize = const Size(400, 800);
    tester.view.devicePixelRatio = 1;
    // The keyboard: 300 px from the bottom.
    tester.view.viewInsets = const FakeViewPadding(bottom: 300);
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: KeyboardScope(
          child: Scaffold(
            body: ListView(
              scrollCacheExtent: const ScrollCacheExtent.pixels(0),
              children: [
                if (leading) ...[
                  const Text('outside', key: Key('outside')),
                  TextAnswerField(
                    key: const Key('line'),
                    value: null,
                    onChanged: (_) {},
                  ),
                ],
                for (var i = 0; i < rows; i++)
                  SizedBox(
                    key: Key('row.$i'),
                    height: height,
                    child: Align(
                      alignment: Alignment.topCenter,
                      child: NumberField(value: null, onChanged: (_) {}),
                    ),
                  ),
                SizedBox(
                  key: const Key('note'),
                  height: height,
                  child: Align(
                    alignment: Alignment.topCenter,
                    child: TextAnswerField(
                      value: null,
                      multiline: true,
                      onChanged: (_) {},
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Finder fieldIn(String key) => find.descendant(
    of: find.byKey(Key(key)),
    matching: find.byType(EditableText),
  );

  bool focused(WidgetTester tester, String key) {
    final f = fieldIn(key);
    return f.evaluate().isNotEmpty &&
        tester.widget<EditableText>(f).focusNode.hasFocus;
  }

  Future<void> focus(WidgetTester tester, String key) async {
    await tester.tap(fieldIn(key));
    await tester.pumpAndSettle();
  }

  bool enabled(WidgetTester tester, String key) =>
      tester.widget<IconButton>(find.byKey(Key(key))).onPressed != null;

  testWidgets('a tap outside the field closes the keyboard', (tester) async {
    await show(tester, leading: true);
    await focus(tester, 'row.0');
    expect(focused(tester, 'row.0'), isTrue);

    await tester.tap(find.byKey(const Key('outside')));
    await tester.pumpAndSettle();

    expect(focused(tester, 'row.0'), isFalse);
    expect(find.byKey(const Key('keyboard.done')), findsNothing);
  });

  testWidgets('the bar is over number and multiline fields only', (
    tester,
  ) async {
    await show(tester, leading: true);
    expect(find.byKey(const Key('keyboard.done')), findsNothing);

    await focus(tester, 'row.0');
    expect(find.byKey(const Key('keyboard.done')), findsOneWidget);

    await focus(tester, 'note');
    expect(find.byKey(const Key('keyboard.done')), findsOneWidget);

    // A single-line text has Return of its own.
    await tester.tap(
      find.descendant(
        of: find.byKey(const Key('line')),
        matching: find.byType(EditableText),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('keyboard.done')), findsNothing);
  });

  testWidgets('without the keyboard there is no bar', (tester) async {
    await show(tester);
    await focus(tester, 'row.0');
    tester.view.viewInsets = FakeViewPadding.zero;
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('keyboard.done')), findsNothing);
  });

  testWidgets('the bar sits right over the keyboard, 48 high', (tester) async {
    await show(tester);
    await focus(tester, 'row.0');
    final bar = tester.getRect(find.byKey(const Key('keyboard.done')));
    expect(bar.bottom, lessThanOrEqualTo(800 - 300));
    expect(bar.height, greaterThanOrEqualTo(SfaSize.minTouchTarget - 8));
    // The field in focus is not under the bar.
    expect(tester.getRect(fieldIn('row.0')).bottom, lessThanOrEqualTo(bar.top));
  });

  testWidgets('↑/↓ move between the fields, not to −/+ buttons', (
    tester,
  ) async {
    await show(tester);
    await focus(tester, 'row.1');

    await tester.tap(find.byKey(const Key('keyboard.next')));
    await tester.pumpAndSettle();
    expect(focused(tester, 'row.2'), isTrue);

    await tester.tap(find.byKey(const Key('keyboard.next')));
    await tester.pumpAndSettle();
    expect(focused(tester, 'note'), isTrue);

    await tester.tap(find.byKey(const Key('keyboard.previous')));
    await tester.pumpAndSettle();
    expect(focused(tester, 'row.2'), isTrue);
  });

  testWidgets('the arrows are inactive on the first and the last field', (
    tester,
  ) async {
    await show(tester);
    await focus(tester, 'row.0');
    expect(enabled(tester, 'keyboard.previous'), isFalse);
    expect(enabled(tester, 'keyboard.next'), isTrue);

    await focus(tester, 'note');
    expect(enabled(tester, 'keyboard.previous'), isTrue);
    expect(enabled(tester, 'keyboard.next'), isFalse);
  });

  testWidgets('a tap on the bar keeps the focus', (tester) async {
    await show(tester);
    await focus(tester, 'row.0');
    // «Up» is inactive on the first field: the tap does nothing, and is not «outside».
    await tester.tap(
      find.byKey(const Key('keyboard.previous')),
      warnIfMissed: false,
    );
    await tester.pumpAndSettle();
    expect(focused(tester, 'row.0'), isTrue);
  });

  testWidgets('«Готово» closes the keyboard', (tester) async {
    await show(tester);
    await focus(tester, 'row.0');

    await tester.tap(find.byKey(const Key('keyboard.done')));
    await tester.pumpAndSettle();

    expect(focused(tester, 'row.0'), isFalse);
    expect(find.byKey(const Key('keyboard.done')), findsNothing);
  });

  testWidgets('↓ scrolls a list that builds rows lazily to the next field', (
    tester,
  ) async {
    // Rows taller than the screen over the keyboard, no cache: the next field is not built.
    await show(tester, rows: 4, height: 700);
    await focus(tester, 'row.0');
    expect(fieldIn('row.1'), findsNothing);

    for (final next in ['row.1', 'row.2', 'row.3', 'note']) {
      await tester.tap(find.byKey(const Key('keyboard.next')));
      await tester.pumpAndSettle();
      expect(focused(tester, next), isTrue, reason: next);
    }
    // The rest of the last row may hold more fields: the end shows when ↓ finds none.
    await tester.tap(find.byKey(const Key('keyboard.next')));
    await tester.pumpAndSettle();
    expect(focused(tester, 'note'), isTrue);
    expect(enabled(tester, 'keyboard.next'), isFalse);

    for (final previous in ['row.3', 'row.2', 'row.1', 'row.0']) {
      await tester.tap(find.byKey(const Key('keyboard.previous')));
      await tester.pumpAndSettle();
      expect(focused(tester, previous), isTrue, reason: previous);
    }
    expect(enabled(tester, 'keyboard.previous'), isFalse);
  });

  testWidgets('Next on a single-line field goes to the next field', (
    tester,
  ) async {
    await show(tester, leading: true);
    await focus(tester, 'line');
    expect(
      tester
          .widget<TextField>(
            find.descendant(
              of: find.byKey(const Key('line')),
              matching: find.byType(TextField),
            ),
          )
          .textInputAction,
      TextInputAction.next,
    );

    await tester.testTextInput.receiveAction(TextInputAction.next);
    await tester.pumpAndSettle();
    expect(focused(tester, 'row.0'), isTrue);
  });
}
