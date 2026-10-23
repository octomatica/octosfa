// S2-UI1 on the emulator of the CI job mobile-it, a weak device profile (2 cores, 3 GB): the block
// of a visit with 100 SKU opens within 1 s and scrolls to its end (RFC-4 principle 8). No server:
// the SKU are seeded into the real encrypted database on the device.
//
// The app runs in debug mode under `flutter test`; the first open compiles the screen's code
// (just in time), which a release build has ahead of time. So the first open warms up and the
// next three are measured, each within the limit.
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/visit/product_block_screen.dart';
import 'package:sfa/features/visit/start_visit.dart';
import 'package:sfa/features/visit/visit_bloc.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../test/helpers/fake_api.dart' show projectId;
import '../test/helpers/field_harness.dart';
import '../test/helpers/product_block.dart';

/// The longest an open may take (S2-UI1).
const limit = Duration(seconds: 1);

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('S2-UI1: a per_product block of 100 SKU opens within 1 s', (
    tester,
  ) async {
    final root = await getTemporaryDirectory();
    // A run cut short leaves its database behind; a fresh one each time.
    final dir = Directory('${root.path}/sfa_product_block');
    if (dir.existsSync()) dir.deleteSync(recursive: true);
    dir.createSync(recursive: true);
    final db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'ca' * 32);
    addTearDown(() async {
      await db.close();
      dir.deleteSync(recursive: true);
    });
    await seedField(db, config: productBlockConfig());
    await seedProducts(db, 100);
    final work = fieldWork(db, dir);
    final config = (await work.data.currentConfig(projectId))!;
    final visitId = await startVisit(
      work,
      session: Session(
        user: await db.select(db.users).getSingle(),
        project: await db.select(db.projects).getSingle(),
      ),
      outlet: (await work.data.outlet(outletA))!,
      config: config,
      template: config.config.templates.single,
    );
    final first = find.byKey(Key('product.${productId(1)}'));

    /// From reading the visit to the first frame with its rows.
    Future<Duration> open() async {
      await tester.pumpWidget(const SizedBox());
      final watch = Stopwatch()..start();
      final bloc = VisitBloc(work, visitId)..add(const VisitOpened());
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
      while (first.evaluate().isEmpty) {
        if (watch.elapsed > const Duration(seconds: 30)) {
          fail('the block did not open in 30 s');
        }
        await tester.pump();
      }
      // The frame that shows the rows; `binding.endOfFrame` never completes under the live
      // binding when no frame is scheduled.
      await tester.pump();
      watch.stop();
      addTearDown(bloc.close);
      return watch.elapsed;
    }

    await open();
    final times = [for (var i = 0; i < 3; i++) await open()]..sort();
    debugPrint('S2-UI1: opened in ${times.map((t) => t.inMilliseconds)} ms');
    expect(times.last, lessThanOrEqualTo(limit));

    // The lazy list reaches its last row.
    await tester.scrollUntilVisible(
      find.byKey(Key('product.${productId(100)}')),
      600,
      scrollable: find
          .descendant(
            of: find.byKey(const Key('rows')),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tester.pumpWidget(const SizedBox());
  });
}
