import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/main.dart';

void main() {
  testWidgets('app starts and shows product name', (tester) async {
    await tester.pumpWidget(const SfaApp());

    expect(find.text('OctoSFA'), findsOneWidget);
  });
}
