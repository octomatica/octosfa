import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/features/visit/start_visit.dart';
import 'package:sfa/features/visit/visit_bloc.dart';

import '../helpers/fake_api.dart' show projectId;
import '../helpers/field_harness.dart';
import '../helpers/product_block.dart';

/// [VisitBloc] with a per_product block (task 2.13): answers by SKU, «Mark the rest» and its
/// undo, hidden answers of one SKU at the finish.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late DateTime now;
  final p1 = productId(1), p2 = productId(2), p3 = productId(3);

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_product_bloc_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c9' * 32);
    await seedField(db, config: productBlockConfig());
    await seedProducts(db, 3);
    now = DateTime.utc(2026, 10, 20, 9);
    work = fieldWork(db, dir, clock: () => now);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<VisitBloc> open() async {
    final session = Session(
      user: await db.select(db.users).getSingle(),
      project: await db.select(db.projects).getSingle(),
    );
    final config = (await work.data.currentConfig(projectId))!;
    final id = await startVisit(
      work,
      session: session,
      outlet: (await work.data.outlet(outletA))!,
      config: config,
      template: config.config.templates.single,
    );
    final bloc = VisitBloc(work, id)..add(const VisitOpened());
    await bloc.stream.firstWhere((s) => s.stage == VisitStage.open);
    return bloc;
  }

  Future<VisitState> until(VisitBloc bloc, bool Function(VisitState) test) =>
      test(bloc.state)
      ? Future.value(bloc.state)
      : bloc.stream.firstWhere(test);

  Future<Map<String, Object?>> saved() async => {
    for (final a in await db.select(db.answers).get())
      '${a.questionKey}@${a.product}': jsonDecode(a.value),
  };

  test(
    'answers by SKU reach the state, the validator and the started rows',
    () async {
      final bloc = await open();
      expect(bloc.state.markRest, isTrue);
      bloc.add(AnswerChanged('on_shelf', true, product: p1));
      final s = await until(bloc, (s) => s.started.contains('avail@$p1'));

      expect(s.content!.productAnswers, {
        p1: {'on_shelf': true},
      });
      expect(s.content!.answers, isEmpty);
      expect(s.visibility['price@$p1'], isTrue);
      expect(s.visibility['price@$p2'], isFalse);
      expect(s.errors.map((e) => (e.key, e.product)), [('price', p1)]);
      await bloc.close();
    },
  );

  test('«Mark the rest» and its undo within 10 s', () async {
    final bloc = await open();
    bloc.add(AnswerChanged('on_shelf', false, product: p1));
    await until(bloc, (s) => s.content!.productAnswers.containsKey(p1));

    bloc.add(RestMarked('on_shelf', [p1, p2, p3]));
    var s = await until(bloc, (s) => s.restMark != null);
    expect(s.restMark!.products, [p2, p3]);
    await until(bloc, (s) => s.content!.productAnswers.length == 3);

    now = now.add(const Duration(seconds: 10));
    bloc.add(const RestMarkUndone());
    s = await until(
      bloc,
      (s) => s.restMark == null && s.content!.productAnswers.length == 1,
    );
    expect(await saved(), {'on_shelf@$p1': false});
    await bloc.close();
  });

  test(
    'undo after 10 s keeps the marks; marking nothing leaves no undo',
    () async {
      final bloc = await open();
      bloc.add(RestMarked('on_shelf', [p1]));
      await until(bloc, (s) => s.restMark != null);

      now = now.add(const Duration(seconds: 11));
      bloc.add(const RestMarkUndone());
      await until(bloc, (s) => s.restMark == null);
      // Another undo without a mark is nothing.
      bloc.add(const RestMarkUndone());
      bloc.add(RestMarked('on_shelf', [p1]));
      bloc.add(const RestMarked('on_shelf', []));
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(bloc.state.restMark, isNull);
      expect(await saved(), {'on_shelf@$p1': true});
      await bloc.close();
    },
  );

  test('a question hidden again for one SKU loses its answer at the finish, not the other SKU', () async {
    final bloc = await open();
    for (final (q, v, p) in [
      ('on_shelf', true, p1),
      ('price', '4.90', p1),
      ('on_shelf', true, p2),
      ('price', '3.10', p2),
    ]) {
      bloc.add(AnswerChanged(q, v, product: p));
    }
    await until(bloc, (s) => s.content!.productAnswers[p2]?['price'] != null);
    // Not on the shelf after all: the price of SKU 1 is hidden; it needs a reason.
    bloc
      ..add(AnswerChanged('on_shelf', false, product: p1))
      ..add(AnswerChanged('reason', 'no_stock', product: p1));
    await until(bloc, (s) => s.content!.productAnswers[p1]?['reason'] != null);

    bloc.add(const FinishRequested());
    await until(bloc, (s) => s.stage == VisitStage.confirming);
    bloc.add(const FinishConfirmed());
    await until(bloc, (s) => s.stage == VisitStage.finished);

    expect(await saved(), {
      'on_shelf@$p1': false,
      'reason@$p1': 'no_stock',
      'on_shelf@$p2': true,
      'price@$p2': '3.10',
    });
    await bloc.close();
  });

  test(
    'a finish check lists the gaps of a per_product block with their SKU',
    () async {
      final bloc = await open();
      bloc.add(AnswerChanged('on_shelf', true, product: p2));
      await until(bloc, (s) => s.started.contains('avail@$p2'));
      bloc.add(const FinishRequested());
      final s = await until(bloc, (s) => s.gaps != null);
      expect(s.gaps!.map((g) => (g.question?.key, g.product)), [('price', p2)]);
      await bloc.close();
    },
  );
}
