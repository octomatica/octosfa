import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show OrderingTerm;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/sync/sync_service.dart';

import '../helpers/fake_api.dart';
import '../helpers/pull_server.dart';
import '../helpers/sku_config.dart';
import '../helpers/sync_harness.dart';

const sku1 = 'BBBBBBBB-0000-4000-8000-000000000001';
const sku2 = 'bbbbbbbb-0000-4000-8000-000000000002';

Map<String, Object?> priceJson(
  String product,
  String value,
  String date, {
  String outlet = outletId,
  String question = 'price',
  bool active = true,
}) => {
  'outlet_id': outlet,
  'product_id': product,
  'question_key': question,
  'value': value,
  'date': date,
  'active': active,
};

/// Task 5.13 (ADR-0068, ADR-0072): stream `last_prices` on the phone and the hints a visit reads.
void main() {
  late Directory dir;
  late SyncHarness h;
  late PullServer server;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_last_prices_sync_test');
    h = await SyncHarness.create(dir);
    server = PullServer({
      outletsStream: [
        [outletJson(outletId)],
      ],
      lastPricesStream: [
        [
          priceJson(sku1, '4.99', '2026-10-14'),
          priceJson(sku2, '12.50', '2026-10-01', question: 'promo_price'),
        ],
        [priceJson(sku2, '3.00', '2026-10-10')],
      ],
    })..priceHint = true;
    h.api.routes[pullPath] = (_, body) => server(body);
    h.api.routes[configPath(1)] = (_, _) =>
        FakeReply(200, jsonDecode(skuConfig()) as Map<String, Object?>);
  });

  tearDown(() async {
    expect(h.errors, isEmpty);
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  Future<List<(String, String, String, String)>> prices() async => [
    for (final r
        in await (h.db.select(h.db.lastPrices)..orderBy([
              (p) => OrderingTerm.asc(p.productId),
              (p) => OrderingTerm.asc(p.questionKey),
            ]))
            .get())
      (r.productId, r.questionKey, r.value, r.date),
  ];

  final outlet = outletId.toLowerCase();
  final p1 = sku1.toLowerCase();

  group('stream last_prices (ADR-0068 p. 3)', () {
    test('asked with the other streams; pages are applied with ids in lower '
        'case', () async {
      await h.sync.sync();

      expect(server.asked.first, contains(lastPricesStream));
      expect(await prices(), [
        (p1, 'price', '4.99', '2026-10-14'),
        (sku2, 'price', '3.00', '2026-10-10'),
        (sku2, 'promo_price', '12.50', '2026-10-01'),
      ]);
      expect(
        (await h.db.select(h.db.lastPrices).get()).map((r) => r.outletId),
        everyElement(outlet),
      );
      expect(
        await h.state(SyncState.cursor(lastPricesStream)),
        'last_prices:2',
      );
      expect(await h.state(SyncState.fullFetch(lastPricesStream)), isNull);
    });

    test('a changed price replaces the row; an inactive one goes', () async {
      await h.sync.sync();
      server.pages[lastPricesStream]!.add([
        priceJson(sku1, '5.49', '2026-10-16'),
        priceJson(sku2, '12.50', '2026-10-01', question: 'promo_price')
          ..['active'] = false,
      ]);

      await h.sync.sync();

      expect(await prices(), [
        (p1, 'price', '5.49', '2026-10-16'),
        (sku2, 'price', '3.00', '2026-10-10'),
      ]);
    });

    test('scope_changed (the flag turned off): the stream starts over and '
        'prices it no longer delivers go', () async {
      await h.sync.sync();
      server
        ..priceHint = false
        ..scopeChanged.add(lastPricesStream)
        ..pages[lastPricesStream] = [[]];

      await h.sync.sync();

      expect(await prices(), isEmpty);
      expect(await h.state(SyncState.fullFetch(lastPricesStream)), isNull);
      expect(await FieldData(h.db).priceHint(), isFalse);
    });

    test('a server without the stream: nothing applied, the other streams '
        'go on', () async {
      h.api.routes[pullPath] = (_, body) {
        final reply = server(body);
        (reply.body['streams']! as Map).remove(lastPricesStream);
        return reply;
      };

      await h.sync.sync();

      expect(await prices(), isEmpty);
      expect(await h.db.select(h.db.outlets).get(), hasLength(1));
      expect(await h.state(SyncState.cursor(lastPricesStream)), isNull);
    });

    test('the cleanup deletes prices older than the window', () async {
      // 2026-10-16 local: the oldest kept is 2026-07-18, 90 days back.
      server.pages[lastPricesStream] = [
        [
          priceJson(sku1, '1.00', '2026-07-17'),
          priceJson(sku2, '2.00', '2026-07-18'),
        ],
      ];

      await h.sync.sync();

      expect(await prices(), [(sku2, 'price', '2.00', '2026-07-18')]);
    });
  });

  group('the hints of a visit (ADR-0072)', () {
    test('the flag of the last pull', () async {
      final data = FieldData(h.db);
      expect(await data.priceHint(), isFalse);
      await h.sync.sync();
      expect(await data.priceHint(), isTrue);
    });

    test('prices of the outlet from the 90 days up to the visit day; a '
        'correction skips the day itself', () async {
      server.pages[lastPricesStream] = [
        [
          priceJson(sku1, '4.99', '2026-10-14'),
          // The visit day: a correction would hint its own accepted answer.
          priceJson(sku1, '5.10', '2026-10-16', question: 'promo_price'),
          // 89 days back is in, 90 days back is out.
          priceJson(sku2, '3.00', '2026-07-19'),
          priceJson(sku2, '3.50', '2026-07-18', question: 'promo_price'),
          // A later day (the phone's clock behind) and another outlet are out.
          priceJson(sku2, '3.20', '2026-10-17', question: 'shelf_price'),
          priceJson(sku1, '9.99', '2026-10-14', outlet: 'other-outlet'),
        ],
      ];
      await h.sync.sync();
      final data = FieldData(h.db);
      Future<Map<String, String>> hints({bool correction = false}) async => {
        for (final MapEntry(:key, :value) in (await data.lastPrices(
          outlet,
          '2026-10-16',
          correction: correction,
        )).entries)
          key: value.value,
      };

      expect(await hints(), {
        lastPriceKey(p1, 'price'): '4.99',
        lastPriceKey(p1, 'promo_price'): '5.10',
        lastPriceKey(sku2, 'price'): '3.00',
      });
      expect(await hints(correction: true), {
        lastPriceKey(p1, 'price'): '4.99',
        lastPriceKey(sku2, 'price'): '3.00',
      });
    });
  });
}
