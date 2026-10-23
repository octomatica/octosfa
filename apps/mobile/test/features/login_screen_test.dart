import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/features/login/login_bloc.dart';
import 'package:sfa/features/login/login_screen.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/ui/octopus/octopus_view.dart';
import 'package:sfa/ui/tokens/tokens.dart';

Widget screen({bool reduceMotion = false, double keyboard = 0}) => MaterialApp(
  localizationsDelegates: AppLocalization.delegates,
  supportedLocales: AppLocalization.locales,
  theme: SfaTheme.light(),
  builder: (context, child) => MediaQuery(
    data: MediaQuery.of(context).copyWith(
      disableAnimations: reduceMotion,
      viewInsets: EdgeInsets.only(bottom: keyboard),
    ),
    child: child!,
  ),
  home: BlocProvider(
    create: (_) => LoginBloc.using((_, _) async => throw StateError('no')),
    child: const LoginScreen(),
  ),
);

void main() {
  testWidgets('the octopus is above the form, and the form is still there', (
    tester,
  ) async {
    await tester.pumpWidget(screen());
    expect(find.byType(OctopusView), findsOneWidget);
    expect(find.byKey(const Key('login.email')), findsOneWidget);
    expect(find.byKey(const Key('login.password')), findsOneWidget);
    expect(find.byKey(const Key('login.submit')), findsOneWidget);
    expect(
      tester.getBottomLeft(find.byType(OctopusView)).dy,
      lessThan(tester.getTopLeft(find.byKey(const Key('login.email'))).dy),
    );
  });

  testWidgets('it animates, and stops when the screen goes away', (
    tester,
  ) async {
    await tester.pumpWidget(screen());
    await tester.pump(const Duration(milliseconds: 100));
    expect(tester.binding.transientCallbackCount, greaterThan(0));
    await tester.pumpWidget(const SizedBox());
    expect(tester.binding.transientCallbackCount, 0);
  });

  testWidgets('«reduce motion»: one still picture, nothing runs', (
    tester,
  ) async {
    await tester.pumpWidget(screen(reduceMotion: true));
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.byType(OctopusView), findsOneWidget);
    expect(tester.binding.transientCallbackCount, 0);
  });

  testWidgets('not in the foreground: it stops', (tester) async {
    await tester.pumpWidget(screen());
    await tester.pump(const Duration(milliseconds: 100));
    for (final state in [
      AppLifecycleState.inactive,
      AppLifecycleState.hidden,
      AppLifecycleState.paused,
    ]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    await tester.pump();
    expect(tester.binding.transientCallbackCount, 0);
    for (final state in [
      AppLifecycleState.hidden,
      AppLifecycleState.inactive,
      AppLifecycleState.resumed,
    ]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }
    await tester.pump();
    expect(tester.binding.transientCallbackCount, greaterThan(0));
  });

  testWidgets('the keyboard takes the octopus away, the form stays', (
    tester,
  ) async {
    await tester.pumpWidget(screen(keyboard: 300));
    await tester.pumpAndSettle();
    expect(find.byType(OctopusView), findsNothing);
    expect(find.byKey(const Key('login.submit')), findsOneWidget);
  });

  testWidgets('a tap on the octopus does not break the form', (tester) async {
    await tester.pumpWidget(screen());
    await tester.tap(find.byType(OctopusView));
    await tester.pump(const Duration(milliseconds: 100));
    await tester.enterText(find.byKey(const Key('login.email')), 'a@b.test');
    expect(tester.takeException(), isNull);
  });
}
