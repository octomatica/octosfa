import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/app_loader.dart';
import 'package:sfa/app/dependencies.dart';
import 'package:sfa/security/secure_store.dart';

void main() {
  testWidgets('S1-M3: a failing key storage shows a message with a retry', (
    tester,
  ) async {
    var attempts = 0;
    Future<AppDependencies> create() async {
      attempts++;
      throw const KeyStoreException('KeyStoreError');
    }

    await tester.pumpWidget(AppLoader(create: create));
    await tester.pump();

    expect(find.byType(StartupErrorScreen), findsOneWidget);
    expect(find.textContaining('Your visits are safe'), findsOneWidget);
    expect(attempts, 1);

    await tester.tap(find.byKey(const Key('startup.retry')));
    await tester.pump();
    await tester.pump();

    expect(attempts, 2);
    expect(find.byType(StartupErrorScreen), findsOneWidget);
  });
}
