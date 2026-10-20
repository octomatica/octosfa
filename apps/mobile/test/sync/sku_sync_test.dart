import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart' show FrozenContext, SnapshotItem;
import 'package:sfa/sync/sync_service.dart';

import '../helpers/fake_api.dart';
import '../helpers/sku_config.dart';
import '../helpers/sync_harness.dart';

const v1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const v2 = 'aaaaaaaa-0000-4000-8000-000000000002';

/// A pull server of task 2.11: every stream serves its [pages] one per request, the cursor being
/// `<stream>:<index of the next page>`; [scopeChanged] streams answer `scope_changed` to their
/// next request with a cursor.
class PullServer {
  PullServer(this.pages, {this.configVersion = 1});

  final Map<String, List<List<Map<String, Object?>>>> pages;
  int? configVersion;
  bool markRest = false;
  final Set<String> scopeChanged = {};

  /// Streams asked for, by request.
  final List<Set<String>> asked = [];

  FakeReply call(Map<String, Object?> body) {
    final streams = (body['streams']! as Map).cast<String, Object?>();
    final out = <String, Object?>{};
    final requested = <String>{};
    for (final MapEntry(key: name, value: cursorInput) in streams.entries) {
      if (cursorInput == null) continue;
      requested.add(name);
      final cursor = (cursorInput as Map)['cursor'] as String?;
      if (cursor != null && scopeChanged.remove(name)) {
        out[name] = {
          'records': <Object?>[],
          'next_cursor': null,
          'has_more': false,
          'scope_changed': true,
        };
        continue;
      }
      final all = pages[name] ?? const [];
      final index = cursor == null ? 0 : int.parse(cursor.split(':').last);
      out[name] = {
        'records': index < all.length ? all[index] : <Object?>[],
        'next_cursor': '$name:${index < all.length ? index + 1 : index}',
        'has_more': index + 1 < all.length,
        'scope_changed': false,
      };
    }
    asked.add(requested);
    return FakeReply(200, {
      'config_version': configVersion,
      'settings': {'mark_rest_on_shelf': markRest},
      'streams': out,
    });
  }
}

void main() {
  late Directory dir;
  late SyncHarness h;
  late PullServer server;

  Map<String, List<List<Map<String, Object?>>>> fullData() => {
    outletsStream: [
      [
        {
          ...outletJson(outletId),
          'chain': 'A',
          'channel': 'super',
          'attributes': {'format': 'big'},
        },
      ],
    ],
    productsStream: [skuProducts().sublist(0, 3), skuProducts().sublist(3)],
    productListsStream: [skuLists()],
    outletAssortmentStream: [skuAssortment(outletId)],
  };

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_sku_sync_test');
    h = await SyncHarness.create(dir);
    server = PullServer(fullData());
    h.api.routes[pullPath] = (_, body) => server(body);
    h.api.routes[configPath(1)] = (_, _) =>
        FakeReply(200, jsonDecode(skuConfig()) as Map<String, Object?>);
  });

  tearDown(() async {
    expect(h.errors, isEmpty);
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  Future<List<String>> ids(Future<List<Object>> rows) async =>
      [for (final r in await rows) (r as dynamic).id as String]..sort();

  group('pull of the SKU streams (ADR-0031, ADR-0033 p. 6)', () {
    test('four streams in one request; the config before SKU pages; SKU data '
        'complete for its version', () async {
      final order = <String>[];
      h.api.routes[pullPath] = (_, body) {
        order.add('pull');
        return server(body);
      };
      h.api.routes[configPath(1)] = (_, _) {
        order.add('config');
        return FakeReply(200, jsonDecode(skuConfig()) as Map<String, Object?>);
      };

      await h.sync.sync();

      expect(server.asked.first, {
        'outlets',
        'products',
        'product_lists',
        'outlet_assortment',
      });
      // The second page of products only; the other streams reached their end.
      expect(server.asked.skip(1), [
        {'products'},
      ]);
      expect(order.take(2), ['pull', 'config']);
      expect(await ids(h.db.select(h.db.products).get()), hasLength(5));
      final cola = await (h.db.select(
        h.db.products,
      )..where((p) => p.id.equals(skuCola.toLowerCase()))).getSingle();
      expect(
        (cola.brand, cola.category, cola.attributes),
        ('X', 'drinks', '{"size":"0.5"}'),
      );
      final promo = await (h.db.select(
        h.db.productLists,
      )..where((l) => l.key.equals('promo'))).getSingle();
      expect(promo.kind, 'static');
      expect(jsonDecode(promo.productIds), [
        skuJuice.toLowerCase(),
        skuCola.toLowerCase(),
      ]);
      final rows = await h.db.select(h.db.outletAssortment).get();
      expect(rows, hasLength(4));
      expect(rows.first.listId, coreList.toLowerCase());
      expect(await h.state(SyncState.skuComplete), '1');
      expect(await h.state(SyncState.currentConfig), '1');
      expect(jsonDecode((await h.state(SyncState.settings))!), {
        'mark_rest_on_shelf': false,
      });
    });

    test('the config does not download: SKU pages are not applied, cursors '
        'stay; outlets are', () async {
      h.api.routes[configPath(1)] = (_, _) => FakeReply(500, error(500, 'x'));

      await h.sync.sync();

      expect(await h.db.select(h.db.outlets).get(), hasLength(1));
      expect(await h.db.select(h.db.products).get(), isEmpty);
      expect(await h.db.select(h.db.productLists).get(), isEmpty);
      expect(await h.state(SyncState.cursor(productsStream)), isNull);
      expect(await h.state(SyncState.skuComplete), isNull);
      expect(server.asked, hasLength(1));
    });

    test(
      'a config newer than the app: SKU of its lists are not applied',
      () async {
        h.api.routes[configPath(1)] = (_, _) => FakeReply(200, {
          ...jsonDecode(skuConfig()) as Map<String, Object?>,
          'schema_version': 99,
        });

        await h.sync.sync();

        expect(await h.db.select(h.db.products).get(), isEmpty);
        expect(await h.state(SyncState.skuComplete), isNull);
      },
    );

    test('nothing published: SKU streams still run and are complete', () async {
      server.configVersion = null;
      server.pages[productListsStream] = const [];
      server.pages[outletAssortmentStream] = const [];

      await h.sync.sync();

      expect(await h.db.select(h.db.products).get(), hasLength(5));
      expect(await h.state(SyncState.skuComplete), 'none');
    });

    test('a break in SKU pages leaves the data incomplete until a session '
        'pulls them to the end (ADR-0033 p. 5)', () async {
      await h.sync.sync();
      expect(await h.state(SyncState.skuComplete), '1');

      // The matrix changes: two pages of assortment, the second one fails.
      server.pages[outletAssortmentStream] = [
        ...server.pages[outletAssortmentStream]!,
        [assortmentJson(outletId, skuChips, active: false)],
        [assortmentJson(outletId, skuJuice)],
      ];
      var calls = 0;
      h.api.routes[pullPath] = (_, body) =>
          ++calls == 2 ? const FakeReply.offline() : server(body);

      await h.sync.sync();
      expect(await h.state(SyncState.skuComplete), isNull);
      final products = [
        for (final r in await h.db.select(h.db.outletAssortment).get())
          r.productId,
      ];
      expect(products, isNot(contains(skuChips.toLowerCase())));

      await h.sync.sync();
      expect(await h.state(SyncState.skuComplete), '1');
      expect(await h.db.select(h.db.outletAssortment).get(), hasLength(4));
    });

    test('a session without SKU changes keeps the data complete', () async {
      await h.sync.sync();
      await h.state(SyncState.skuComplete);
      server.asked.clear();

      await h.sync.sync();

      expect(server.asked, hasLength(1));
      expect(await h.state(SyncState.skuComplete), '1');
    });

    test('scope_changed: the stream starts over and lists it no longer '
        'delivers go', () async {
      await h.sync.sync();
      expect(await h.db.select(h.db.productLists).get(), hasLength(2));

      server.scopeChanged.add(productListsStream);
      server.pages[productListsStream] = [
        [skuLists().first],
      ];
      await h.sync.sync();

      expect(
        [for (final l in await h.db.select(h.db.productLists).get()) l.key],
        ['core'],
      );
      expect(await h.state(SyncState.fullFetch(productListsStream)), isNull);
      expect(await h.state(SyncState.skuComplete), '1');
    });

    test('scope_changed of the assortment: rows of an outlet no longer '
        'assigned go after the refetch', () async {
      await h.sync.sync();
      expect(await h.db.select(h.db.outletAssortment).get(), hasLength(4));

      server.scopeChanged.add(outletAssortmentStream);
      server.pages[outletAssortmentStream] = [
        [assortmentJson(outletId, skuCola)],
      ];
      await h.sync.sync();

      expect(
        [
          for (final r in await h.db.select(h.db.outletAssortment).get())
            r.productId,
        ],
        [skuCola.toLowerCase()],
      );
      expect(await h.state(SyncState.skuComplete), '1');
    });

    test('a SKU stream the server does not serve: not asked again, the data '
        'is not complete', () async {
      h.api.routes[pullPath] = (_, body) {
        final reply = server(body);
        (reply.body['streams']! as Map).remove(outletAssortmentStream);
        return reply;
      };

      await h.sync.sync();

      expect(
        server.asked.skip(1).any((s) => s.contains(outletAssortmentStream)),
        isFalse,
      );
      expect(await h.db.select(h.db.products).get(), hasLength(5));
      expect(await h.state(SyncState.skuComplete), isNull);
    });

    test(
      'a version published during the session asks the SKU streams again',
      () async {
        h.api.routes[configPath(2)] = (_, _) => FakeReply(
          200,
          jsonDecode(skuConfig(version: 2)) as Map<String, Object?>,
        );
        var calls = 0;
        h.api.routes[pullPath] = (_, body) {
          // Version 2 appears with the second page of products.
          if (++calls == 2) server.configVersion = 2;
          return server(body);
        };

        await h.sync.sync();

        // Products reached their end in the answer that brought version 2; the other two were done.
        expect(server.asked.last, {productListsStream, outletAssortmentStream});
        expect(await h.state(SyncState.currentConfig), '2');
        expect(await h.state(SyncState.skuComplete), '2');
      },
    );
  });

  group('the visit goes up with its context (ADR-0027, ADR-0033 p. 4)', () {
    Future<void> seedConfig() async {
      await h.db
          .into(h.db.configVersions)
          .insert(
            ConfigVersionsCompanion.insert(
              projectId: projectId,
              version: 1,
              document: skuConfig(),
            ),
          );
      await h.db
          .into(h.db.syncState)
          .insertOnConflictUpdate(
            SyncStateCompanion.insert(
              key: SyncState.currentConfig,
              value: const Value('1'),
            ),
          );
    }

    Future<void> finish(String id, {bool withContext = true}) async {
      await h.visits.createDraft(
        id: id,
        userId: userId,
        projectId: projectId,
        outletId: outletId,
        configVersion: 1,
        templateKey: 'shelf',
        startedAt: h.clock.now.subtract(const Duration(minutes: 20)),
        freeze: withContext
            ? () async => const FrozenContext(
                {
                  'city': 'Warsaw',
                  'chain': 'A',
                  'channel': 'super',
                  'format': 'big',
                },
                {
                  'core': [
                    SnapshotItem(
                      id: 'aaaaaaaa-0000-4000-8000-0000000000c1',
                      externalCode: 'SKU-C1',
                      name: 'Cola',
                      attrs: {
                        'brand': 'X',
                        'category': 'drinks',
                        'size': '0.5',
                      },
                    ),
                  ],
                },
              )
            : null,
      );
      await h.visits.complete(id, finishedAt: h.clock.now);
    }

    test('attributes cut to those of conditions; every per_product block, an '
        'empty one included', () async {
      await seedConfig();
      await finish(v1);
      h.api.routes[visitPath(v1)] = (_, _) =>
          const FakeReply(201, {'missing_photo_ids': <String>[]});
      server.configVersion = 1;

      await h.sync.sync(upOnly: true);

      final body = h
          .api
          .bodies[h.api.requests.indexWhere((r) => r.path == visitPath(v1))];
      expect(body['context'], {
        // `chain` is read by `applies_to` only: the start, not the server's check.
        'outlet': {'channel': 'super'},
        'snapshots': [
          {
            'block': 'core',
            'products': [
              {
                'id': 'aaaaaaaa-0000-4000-8000-0000000000c1',
                'attrs': {'category': 'drinks'},
              },
            ],
          },
          {'block': 'promo', 'products': <Object?>[]},
        ],
      });
    });

    test(
      'a visit of a build without a snapshot goes without context',
      () async {
        await seedConfig();
        await finish(v2, withContext: false);
        h.api.routes[visitPath(v2)] = (_, _) =>
            const FakeReply(201, {'missing_photo_ids': <String>[]});

        await h.sync.sync(upOnly: true);

        final body = h
            .api
            .bodies[h.api.requests.indexWhere((r) => r.path == visitPath(v2))];
        expect(body.containsKey('context') ? body['context'] : null, isNull);
      },
    );

    test('without its config every stored attribute goes', () async {
      await finish(v1);
      h.api.routes[visitPath(v1)] = (_, _) =>
          const FakeReply(201, {'missing_photo_ids': <String>[]});

      await h.sync.sync(upOnly: true);

      final body = h
          .api
          .bodies[h.api.requests.indexWhere((r) => r.path == visitPath(v1))];
      final context = body['context']! as Map;
      expect((context['outlet'] as Map).keys, hasLength(4));
      expect(((context['snapshots'] as List).single as Map)['block'], 'core');
    });

    test('the config of a finished visit not yet sent is kept', () async {
      await seedConfig();
      await finish(v1);
      h.api.routes[visitPath(v1)] = (_, _) => const FakeReply.offline();
      server.configVersion = 2;
      h.api.routes[configPath(2)] = (_, _) => FakeReply(
        200,
        jsonDecode(skuConfig(version: 2)) as Map<String, Object?>,
      );

      await h.sync.sync();

      final versions = [
        for (final c in await h.db.select(h.db.configVersions).get()) c.version,
      ]..sort();
      expect(versions, [1, 2]);
    });
  });
}
