import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/features/visit/visit_screen.dart';
import 'package:sfa/l10n/language.dart';

void main() {
  Future<Future<bool>> ask(WidgetTester tester, TargetPlatform platform) async {
    late Future<bool> answer;
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: ThemeData(platform: platform),
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () => answer = confirmFinish(context),
            child: const Text('ask'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('ask'));
    await tester.pumpAndSettle();
    return answer;
  }

  testWidgets('RFC-4: on Android the confirmation is a bottom sheet', (
    tester,
  ) async {
    final answer = await ask(tester, TargetPlatform.android);

    expect(find.byType(BottomSheet), findsOneWidget);
    expect(find.text('Finish the visit?'), findsOneWidget);
    await tester.tap(find.byKey(const Key('confirm.cancel')));
    await tester.pumpAndSettle();
    expect(await answer, isFalse);
  });

  testWidgets('RFC-4: on iOS the confirmation is an action sheet', (
    tester,
  ) async {
    final answer = await ask(tester, TargetPlatform.iOS);

    expect(find.byType(CupertinoActionSheet), findsOneWidget);
    await tester.tap(find.byKey(const Key('confirm.finish')));
    await tester.pumpAndSettle();
    expect(await answer, isTrue);
  });

  testWidgets('dismissing the sheet does not finish', (tester) async {
    final answer = await ask(tester, TargetPlatform.android);

    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();
    expect(await answer, isFalse);
  });
}
