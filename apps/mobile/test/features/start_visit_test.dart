import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show OrderingTerm, Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/features/visit/start_visit.dart';
import 'package:sfa/features/visit/visit_context.dart';

import '../helpers/fake_api.dart' show projectId;
import '../helpers/field_harness.dart';
import '../helpers/sku_config.dart';

// Task 2.11, ADR-0033: which templates start at an outlet, and the SKU snapshot a visit keeps.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_start_visit_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'd5' * 32);
    await seedField(db, config: skuConfig());
    await setOutlet(db, outletA, chain: 'A', channel: 'super');
    await setOutlet(db, outletB, chain: 'B');
    work = fieldWork(
      db,
      dir,
      location: FakeLocation(),
      camera: FakeCamera(dir),
    );
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<CurrentConfig> config() async =>
      (await work.data.currentConfig(projectId))!;

  Future<OutletRow> outlet(String id) async => (await work.data.outlet(id))!;

  Future<String> start(String outletId, {String template = 'shelf'}) async {
    final session = Session(
      user: await db.select(db.users).getSingle(),
      project: await db.select(db.projects).getSingle(),
    );
    final c = await config();
    return startVisit(
      work,
      session: session,
      outlet: await outlet(outletId),
      config: c,
      template: c.config.templates.firstWhere((t) => t.key == template),
    );
  }

  Future<Map<String, List<String>>> snapshot(String visitId) async {
    final content = await work.data.watchVisit(visitId).first;
    return {
      for (final MapEntry(:key, :value) in content!.snapshots.entries)
        key: [for (final p in value) p.name],
    };
  }

  group('templates at an outlet (ADR-0033 p. 1)', () {
    test(
      'applies_to of the outlet and allow_unplanned decide, in config order',
      () async {
        final c = await config();
        expect(availableTemplates(c, await outlet(outletA)).map((t) => t.key), [
          'shelf',
          'audit',
        ]);
        expect(availableTemplates(c, await outlet(outletB)).map((t) => t.key), [
          'audit',
        ]);
      },
    );

    test('a template with SKU blocks waits for the SKU of the current config '
        '(ADR-0033 p. 5)', () async {
      final c = await config();
      final shelf = c.config.templates.firstWhere((t) => t.key == 'shelf');
      final audit = c.config.templates.firstWhere((t) => t.key == 'audit');
      final a = await outlet(outletA);

      // Nothing pulled yet.
      expect(await skuReady(work.data, c, shelf, a), isFalse);
      expect(await skuReady(work.data, c, audit, a), isTrue);

      // Lists on the phone, but the last SKU pull did not finish.
      await seedSku(db, outletA, version: null);
      expect(await skuReady(work.data, c, shelf, a), isFalse);

      // Finished for another version.
      await setSkuComplete(db, '2');
      expect(await skuReady(work.data, c, shelf, a), isFalse);

      await setSkuComplete(db, '1');
      expect(await skuReady(work.data, c, shelf, a), isTrue);
    });

    test('a list of the template missing on the phone blocks it', () async {
      await db.delete(db.configVersions).go();
      await db
          .into(db.configVersions)
          .insert(
            ConfigVersionsCompanion.insert(
              projectId: projectId,
              version: 1,
              document: skuConfig(coreListKey: 'gone'),
            ),
          );
      await seedSku(db, outletA);
      final c = await config();
      final shelf = c.config.templates.firstWhere((t) => t.key == 'shelf');
      expect(
        await skuReady(work.data, c, shelf, await outlet(outletA)),
        isFalse,
      );
    });
  });

  group('the snapshot (ADR-0033 p. 2–3, S2-M1)', () {
    test('assortment ∩ active SKU ∩ product_filter, by category, name, code; '
        'a static list for every outlet', () async {
      await seedSku(db, outletA);

      final id = await start(outletA);

      // Old is inactive, Chips is brand Y; Fanta has no category and goes last.
      // The promo block keeps its SKU while hidden by a condition: visibility may change.
      expect(await snapshot(id), {
        'core': ['Cola', 'Fanta'],
        'promo': ['Cola', 'Juice'],
      });
      final rows =
          await (db.select(db.visitProducts)
                ..where((p) => p.blockKey.equals('core'))
                ..orderBy([(p) => OrderingTerm.asc(p.position)]))
              .get();
      expect(rows.first.productId, skuCola.toLowerCase());
      expect(rows.first.externalCode, 'SKU-C1');
      expect(jsonDecode(rows.first.attrs), {
        'brand': 'X',
        'category': 'drinks',
        'size': '0.5',
      });
    });

    test('an inactive list gives an empty snapshot; a template without SKU '
        'blocks has none', () async {
      await seedSku(db, outletA, promoActive: false);

      expect(await snapshot(await start(outletA)), {
        'core': ['Cola', 'Fanta'],
      });
      await db.delete(db.visits).go();
      expect(await snapshot(await start(outletA, template: 'audit')), isEmpty);
    });

    test('outlet attributes and SKU stay as at the start: imports during the '
        'visit change nothing (S2-5, S2-10)', () async {
      await seedSku(db, outletA);
      final id = await start(outletA);

      // The matrix, a SKU and the outlet change while the visit is open.
      await db.delete(db.outletAssortment).go();
      await (db.update(db.products)
            ..where((p) => p.id.equals(skuCola.toLowerCase())))
          .write(const ProductsCompanion(brand: Value('Z')));
      await setOutlet(db, outletA, chain: 'B', channel: 'hyper');

      final content = (await work.data.watchVisit(id).first)!;
      expect(await snapshot(id), {
        'core': ['Cola', 'Fanta'],
        'promo': ['Cola', 'Juice'],
      });
      final shelf = (await config()).config.templates.firstWhere(
        (t) => t.key == 'shelf',
      );
      final context = answerContextOf(shelf, content);
      expect(context.outlet, {
        'city': 'Warsaw',
        'chain': 'A',
        'channel': 'super',
      });
      expect(context.snapshots['core']!.first.attrs['brand'], 'X');
    });

    test(
      'a visit of a build without a snapshot reads the outlet as it is now',
      () async {
        await work.visits.createDraft(
          id: 'old-visit',
          userId: (await db.select(db.users).getSingle()).id,
          projectId: projectId,
          outletId: outletA,
          configVersion: 1,
          templateKey: 'shelf',
          startedAt: DateTime.utc(2026, 10, 20, 8),
        );
        await setOutlet(db, outletA, chain: 'C');
        final content = (await work.data.watchVisit('old-visit').first)!;
        final shelf = (await config()).config.templates.firstWhere(
          (t) => t.key == 'shelf',
        );
        final context = answerContextOf(shelf, content);
        expect(context.outlet['chain'], 'C');
        expect(context.snapshots, {'core': isEmpty, 'promo': isEmpty});
      },
    );

    test('300 SKU go into the snapshot in one start', () async {
      await seedSku(db, outletA);
      for (var i = 0; i < 300; i++) {
        final id = 'dddddddd-0000-4000-8000-${i.toString().padLeft(12, '0')}';
        await db
            .into(db.products)
            .insert(
              ProductsCompanion.insert(
                id: id,
                externalCode: 'B-$i',
                name: 'Bulk ${i.toString().padLeft(3, '0')}',
                brand: const Value('X'),
                category: const Value('bulk'),
                attributes: '{}',
                active: true,
              ),
            );
        await db
            .into(db.outletAssortment)
            .insert(
              OutletAssortmentCompanion.insert(
                id: 'e$i',
                listId: coreList.toLowerCase(),
                outletId: outletA,
                productId: id,
              ),
            );
      }
      final names = (await snapshot(await start(outletA)))['core']!;
      expect(names, hasLength(302));
      expect(names.take(2), ['Bulk 000', 'Bulk 001']);
      expect(names.skip(300), ['Cola', 'Fanta']);
    });
  });

  group('the start checks the SKU data again (ADR-0033 p. 5)', () {
    Future<int> visits() async => (await db.select(db.visits).get()).length;

    test(
      'a sync since the card opened left the SKU data incomplete: no visit',
      () async {
        await seedSku(db, outletA);
        // The card saw complete data; then a pull started changing it.
        await db.delete(db.syncState).go();
        await db
            .into(db.syncState)
            .insert(
              SyncStateCompanion.insert(
                key: SyncState.currentConfig,
                value: const Value('1'),
              ),
            );

        await expectLater(start(outletA), throwsA(isA<SkuNotReady>()));
        expect(await visits(), 0);
        expect(await db.select(db.visitProducts).get(), isEmpty);
      },
    );

    test('another config became current: no visit on the old one', () async {
      await seedSku(db, outletA);
      final stale = await config();
      await setSkuComplete(db, '2');
      await db
          .into(db.syncState)
          .insertOnConflictUpdate(
            SyncStateCompanion.insert(
              key: SyncState.currentConfig,
              value: const Value('2'),
            ),
          );
      final session = Session(
        user: await db.select(db.users).getSingle(),
        project: await db.select(db.projects).getSingle(),
      );

      await expectLater(
        startVisit(
          work,
          session: session,
          outlet: await outlet(outletA),
          config: stale,
          template: stale.config.templates.first,
        ),
        throwsA(isA<SkuNotReady>()),
      );
      expect(await visits(), 0);
    });

    test(
      'a list gone from the phone: no visit, not an empty snapshot',
      () async {
        await seedSku(db, outletA);
        await (db.delete(
          db.productLists,
        )..where((l) => l.key.equals('core'))).go();

        await expectLater(start(outletA), throwsA(isA<SkuNotReady>()));
        expect(await visits(), 0);
      },
    );

    test('a form without SKU blocks starts whatever the SKU data', () async {
      expect(await snapshot(await start(outletA, template: 'audit')), isEmpty);
    });

    test(
      'the outlet attributes are those at the tap, not at the card',
      () async {
        await seedSku(db, outletA);
        final card = await outlet(outletA);
        await setOutlet(db, outletA, chain: 'A', channel: 'hyper');
        final c = await config();
        final id = await startVisit(
          work,
          session: Session(
            user: await db.select(db.users).getSingle(),
            project: await db.select(db.projects).getSingle(),
          ),
          outlet: card,
          config: c,
          template: c.config.templates.first,
        );
        final content = (await work.data.watchVisit(id).first)!;
        expect(content.outletAttrs!['channel'], 'hyper');
      },
    );

    test(
      'a list made again under the same key: the active one is used',
      () async {
        await seedSku(db, outletA);
        await (db.update(db.productLists)..where((l) => l.key.equals('promo')))
            .write(const ProductListsCompanion(active: Value(false)));
        await db
            .into(db.productLists)
            .insert(
              ProductListsCompanion.insert(
                id: 'new-promo',
                key: 'promo',
                name: 'Promo again',
                kind: 'static',
                active: true,
                productIds: '["${skuJuice.toLowerCase()}"]',
              ),
            );
        expect((await snapshot(await start(outletA)))['promo'], ['Juice']);
      },
    );
  });

  test('the project flag of the last pull is read back', () async {
    expect(await work.data.markRestOnShelf(), isFalse);
    await db
        .into(db.syncState)
        .insert(
          SyncStateCompanion.insert(
            key: SyncState.settings,
            value: const Value('{"mark_rest_on_shelf":true}'),
          ),
        );
    expect(await work.data.markRestOnShelf(), isTrue);
  });

  test('the location log records the start with the id of the visit it '
      'creates (L.5, ADR-0124 p. 2)', () async {
    await db
        .into(db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.settings,
            value: Value(jsonEncode({'location_log_enabled': true})),
          ),
        );

    final id = await start(outletB, template: 'audit');

    final [point] = await db.select(db.locationPoints).get();
    expect((point.source, point.visitId), ('visit_start', id));
    expect(
      (point.latitude, point.longitude, point.accuracyM),
      (52.23, 21.01, 8),
    );
  });
}

Future<void> setOutlet(
  AppDatabase db,
  String id, {
  String? chain,
  String? channel,
}) => (db.update(db.outlets)..where((o) => o.id.equals(id))).write(
  OutletsCompanion(chain: Value(chain), channel: Value(channel)),
);

Future<void> setSkuComplete(AppDatabase db, String version) => db
    .into(db.syncState)
    .insertOnConflictUpdate(
      SyncStateCompanion.insert(
        key: SyncState.skuComplete,
        value: Value(version),
      ),
    );
