// Integration test of task 5.13 on a device or emulator against the API in containers
// (integration_test/stack.sh): the last price of a SKU comes with the pull once the project flag is
// on, and a visit without network shows it under the price field, not in it (S5-10, ADR-0068,
// ADR-0072). The stand has no worker: stack.sh writes the last price as the worker would.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/price_hint_test.dart --dart-define-from-file=integration_test/stack.json
import 'package:flutter/material.dart' hide Stack;
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/features/visit/product_block_screen.dart';
import 'package:sfa/features/visit/start_visit.dart';
import 'package:sfa/features/visit/visit_bloc.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../test/helpers/field_harness.dart';
import 'sync_stack.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Stack stack;
  Server? server;
  late String project;

  setUp(() async {
    stack = await Stack.create();
    server = await Server.signIn();
    project = await stack.projectId;
  });

  tearDown(() async {
    // The other tests of the stand run with the flag as it was set up: off.
    await server?.setPriceHint(project, false);
    server?.close();
    server = null;
    await stack.dispose();
  });

  testWidgets('S5-10: the last price after a pull, shown without network under '
      'the price field', (tester) async {
    await server!.setPriceHint(project, false);
    await stack.sync.sync();
    expect(await stack.db.select(stack.db.lastPrices).get(), isEmpty);

    // The flag on: the stream starts over and brings the price.
    await server!.setPriceHint(project, true);
    await stack.sync.sync();
    final price = (await stack.db.select(stack.db.lastPrices).getSingle());
    expect(
      (price.outletId, price.questionKey, price.value),
      (outletId, 'sku_price', '4.99'),
    );

    // A day without network from here on.
    stack.api.rule = (_) => Break.request;
    stack.storage.rule = (_) => Break.request;
    final data = FieldData(stack.db);
    final work = fieldWork(stack.db, stack.dir);
    final config = (await data.currentConfig(project))!;
    final (user, stored) = (await stack.db.loadSession())!;
    final visitId = await startVisit(
      work,
      session: Session(user: user, project: stored),
      outlet: (await data.outlet(outletId))!,
      config: config,
      template: config.config.templates.firstWhere((t) => t.key == 'sku_visit'),
    );
    final bloc = VisitBloc(work, visitId)..add(const VisitOpened());
    addTearDown(bloc.close);
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home: BlocProvider.value(
          value: bloc,
          child: ProductBlockScreen(work: work, index: 0),
        ),
      ),
    );
    final row = find.byKey(Key('product.${price.productId}'));
    for (var i = 0; i < 300 && row.evaluate().isEmpty; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    await tester.tap(
      find.descendant(of: row, matching: find.byKey(const Key('answer.yes'))),
    );
    await tester.pumpAndSettle();

    final hint = find.descendant(
      of: row,
      matching: find.byKey(const Key('question.last_price')),
    );
    expect(hint, findsOneWidget);
    final text = tester.widget<Text>(hint).data!;
    expect(text, matches(RegExp(r'^Last time: 4[.,]99 EUR \(\d\d\.\d\d\)$')));
    // A hint, not an answer: nothing is saved for the price.
    final answers = await stack.db.select(stack.db.answers).get();
    expect(answers.where((a) => a.questionKey == 'sku_price'), isEmpty);
    await tester.pumpWidget(const SizedBox());
  });
}
