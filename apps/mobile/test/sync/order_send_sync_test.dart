import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' hide isNull, isNotNull;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/orders.dart';
import 'package:sfa/sync/sync_service.dart';

import '../helpers/fake_api.dart';
import '../helpers/orders.dart';
import '../helpers/pull_server.dart';
import '../helpers/sku_config.dart';
import '../helpers/sync_harness.dart';

const orderA = 'e2000000-0000-4000-8000-00000000000a';
const orderB = 'e2000000-0000-4000-8000-00000000000b';
const outletB = '44444444-4444-4444-8444-444444444444';
const otherUser = '99999999-9999-4999-8999-999999999999';

String orderPath(String id) => '/api/mobile/v1/projects/$projectId/orders/$id';

/// The body «Send» froze for a draft of [outlet] with one line of [product].
Map<String, Object?> frozenBody(String outlet, {String product = 'p-1'}) => {
  'outlet_id': outlet,
  'contract_id': contractC1,
  'warehouse_id': warehouseW1,
  'price_list_id': listBase,
  'delivery_date': '2026-10-20',
  'promo_participation': false,
  'created_on_device_at': '2026-10-16T08:00:00.000Z',
  'device_total_sum': '120.00',
  'lines': [
    {'product_id': 'p-0', 'quantity': 1, 'price_list_id': listBase},
    {'product_id': product, 'quantity': 2, 'price_list_id': listBase},
  ],
};

/// Task O.14 (RFC-7 «Отправка», ADR-0139): queued orders go up as `PUT /orders/{uuid}`.
void main() {
  late Directory dir;
  late SyncHarness h;
  late OrderData orders;

  /// A queued order of [outlet] under [id], as «Send» leaves it.
  Future<void> queued(
    String outlet,
    String id, {
    String user = userId,
    Map<String, Object?>? body,
  }) async {
    await putDraft(h.db, outletId: outlet, userId: user);
    await putLine(
      h.db,
      outletId: outlet,
      userId: user,
      product: 'p-1',
      quantity: 2,
    );
    await (h.db.update(
      h.db.orderDrafts,
    )..where((d) => d.outletId.equals(outlet) & d.userId.equals(user))).write(
      OrderDraftsCompanion(
        id: Value(id),
        status: const Value(OrderDraftStatus.queued),
        body: Value(jsonEncode(body ?? frozenBody(outlet))),
      ),
    );
    await h.db
        .into(h.db.outbox)
        .insert(
          OutboxCompanion.insert(
            kind: OutboxKind.order,
            entityId: id,
            createdAt: h.clock.now,
          ),
        );
  }

  FakeReply accepted(String id, String outlet, {int number = 41}) => FakeReply(
    201,
    orderJson(id, outletId: outlet, number: number, total: '132.00'),
  );

  Future<OrderDraftRow?> draftOf(String outlet, {String user = userId}) =>
      orders.draft(user, outlet);

  Future<List<OutboxRow>> entries() => h.db.select(h.db.outbox).get();

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_order_send_sync_test');
    h = await SyncHarness.create(dir);
    orders = OrderData(h.db, FieldData(h.db));
  });

  tearDown(() async {
    expect(h.errors, isEmpty);
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  test('a queued order goes with its frozen body; the answer puts it into '
      '«Sent» and the draft goes (spec §20 No. 16, 21)', () async {
    await queued(outletId, orderA);
    String? sending;
    h.api.routes[orderPath(orderA)] = (_, _) async {
      sending = await orders.sendingOrder();
      return accepted(orderA, outletId);
    };

    await h.sync.sync(upOnly: true);

    expect(h.api.bodies.last, frozenBody(outletId));
    // While the PUT was in flight «Back to draft» waited for it (RFC-7).
    expect(sending, orderA);
    expect(await orders.sendingOrder(), isNull);
    expect(await draftOf(outletId), isNull);
    expect(await orders.lines(userId, outletId), isEmpty);
    expect(await entries(), isEmpty);
    final sent = await orders.watchSent().first;
    expect(sent.single.order.number, 41);
    expect(await orders.acceptedNumber(orderA), 41);
  });

  test('without the network the order stays queued and goes later with the '
      'same body; a repeat after a lost answer is the same order (spec §20 '
      'No. 15, 19)', () async {
    await queued(outletId, orderA);
    var online = false;
    final bodies = <Map<String, Object?>>[];
    h.api.routes[orderPath(orderA)] = (_, body) {
      bodies.add(body);
      if (!online) return const FakeReply.offline();
      // The server already has it: 200 and the order as it is (ADR-0132 p. 2).
      return FakeReply(200, orderJson(orderA, outletId: outletId));
    };

    await h.sync.sync(upOnly: true);
    expect((await draftOf(outletId))!.status, OrderDraftStatus.queued);
    final entry = (await entries()).single;
    expect((entry.attempts, entry.lastError), (1, 'offline'));

    online = true;
    await h.sync.sync(upOnly: true, manual: true);

    expect(bodies, hasLength(2));
    expect(bodies.first, bodies.last);
    expect(await draftOf(outletId), isNull);
    expect(await entries(), isEmpty);
  });

  test(
    'a refusal makes the order «Rejected» with its causes, lines named by '
    'their SKU; the other orders of the queue go on (scenario O-5)',
    () async {
      await queued(outletId, orderA);
      await queued(outletB, orderB);
      h.api.routes[orderPath(orderA)] = (_, _) => const FakeReply(422, {
        'statusCode': 422,
        'error': 'Unprocessable Entity',
        'message': 'rejected',
        'code': 'delivery_date_closed',
        'errors': [
          {'field': 'delivery_date', 'line': null, 'code': 'closed'},
          {'field': 'price_list_id', 'line': 1, 'code': 'no_price'},
          {'field': 'quantity', 'line': 7, 'code': 'not_positive'},
        ],
      });
      h.api.routes[orderPath(orderB)] = (_, _) => accepted(orderB, outletB);

      await h.sync.sync(upOnly: true);

      final rejected = (await draftOf(outletId))!;
      expect(rejected.status, OrderDraftStatus.rejected);
      // The content stays as it was (spec §20 No. 17).
      expect((await orders.lines(userId, outletId)).single.quantity, 2);
      final refusal = OrderRefusal.of(rejected)!;
      expect(refusal.code, 'delivery_date_closed');
      expect(
        [for (final c in refusal.fieldCauses) c.field],
        ['delivery_date', 'quantity'],
      );
      expect(refusal.lineCauses('p-1').single.code, 'no_price');
      expect(await draftOf(outletB), isNull);
      expect(await entries(), isEmpty);
    },
  );

  test('403 orders_not_allowed refuses the order only, the session goes on; '
      '409 and 400 refuse it too (ADR-0132 p. 2, 7)', () async {
    await queued(outletId, orderA);
    await queued(outletB, orderB);
    h.api.routes[orderPath(orderA)] = (_, _) => const FakeReply(403, {
      'statusCode': 403,
      'error': 'Forbidden',
      'message': 'no',
      'code': 'orders_not_allowed',
    });
    h.api.routes[orderPath(orderB)] = (_, _) => const FakeReply(409, {
      'statusCode': 409,
      'error': 'Conflict',
      'message': 'other body',
      'code': 'conflict',
    });

    await h.sync.sync(upOnly: true);

    expect(
      OrderRefusal.of((await draftOf(outletId))!)!.code,
      'orders_not_allowed',
    );
    expect(OrderRefusal.of((await draftOf(outletB))!)!.code, 'conflict');
    expect((await h.sync.watchStatus().first).noAccess, isFalse);

    await (h.db.delete(h.db.orderDrafts)).go();
    await queued(outletId, orderA);
    h.api.routes[orderPath(orderA)] = (_, _) => FakeReply(
      400,
      error(400, 'body/lines must NOT have fewer than 1 items'),
    );
    await h.sync.sync(upOnly: true);
    expect(OrderRefusal.of((await draftOf(outletId))!)!.code, 'validation');
  });

  test('a 403 without the order code ends the session: the order waits '
      '(ADR-0021 p. 2)', () async {
    await queued(outletId, orderA);
    h.api.routes[orderPath(orderA)] = (_, _) =>
        FakeReply(403, error(403, 'Forbidden'));

    await h.sync.sync(upOnly: true);

    expect((await draftOf(outletId))!.status, OrderDraftStatus.queued);
    expect(await entries(), hasLength(1));
    expect(await orders.sendingOrder(), isNull);
  });

  test('a server error retries later; an order of another user waits for '
      'them (ADR-0021 p. 8)', () async {
    await queued(outletId, orderA);
    await queued(outletB, orderB, user: otherUser);
    h.api.routes[orderPath(orderA)] = (_, _) =>
        FakeReply(503, error(503, 'busy'));

    await h.sync.sync(upOnly: true);

    expect(h.api.count(orderPath(orderB)), 0);
    expect((await draftOf(outletId))!.status, OrderDraftStatus.queued);
    final byId = {for (final e in await entries()) e.entityId: e};
    expect(byId[orderA]!.lastError, '503');
    expect(byId[orderB]!.attempts, 0);
  });

  test('an entry whose order was taken back goes without a request', () async {
    await h.db
        .into(h.db.outbox)
        .insert(
          OutboxCompanion.insert(
            kind: OutboxKind.order,
            entityId: orderA,
            createdAt: h.clock.now,
          ),
        );

    await h.sync.sync(upOnly: true);

    expect(h.api.count(orderPath(orderA)), 0);
    expect(await entries(), isEmpty);
  });

  test('the indicator counts queued orders and drafts of the user; the '
      'background is not settled while one is queued', () async {
    await queued(outletId, orderA);
    await putDraft(h.db, outletId: outletB);
    await queued(
      '55555555-5555-4555-8555-555555555555',
      orderB,
      user: otherUser,
    );

    final status = await h.sync.watchStatus().first;
    expect((status.pendingOrders, status.orderDrafts), (1, 1));
    expect(await h.sync.uploadSettled(), isFalse);
  });

  test('a deactivated account still sends its queued orders (ADR-0132 '
      'p. 7)', () async {
    await queued(outletId, orderA);
    await h.db
        .into(h.db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.uploadUntil,
            value: const Value('2026-10-20T00:00:00Z'),
          ),
        );
    h.api.routes[orderPath(orderA)] = (_, _) => accepted(orderA, outletId);

    await h.sync.sync();

    expect(h.paths, [orderPath(orderA)]);
    expect(await draftOf(outletId), isNull);
  });

  test('an attempt of unclear outcome marks the draft, a connection that '
      'never opened does not (ADR-0139 p. 3)', () async {
    await queued(outletId, orderA);
    await queued(outletB, orderB);
    h.api.routes[orderPath(orderA)] = (_, _) => const FakeReply.offline();
    await h.sync.sync(upOnly: true);
    expect((await draftOf(outletId))!.sendAttempted, isFalse);
    expect(h.paths, isNot(contains(orderPath(orderB))));

    h.api.routes[orderPath(orderA)] = (_, _) => const FakeReply.lost();
    await h.sync.sync(upOnly: true, manual: true);
    expect((await draftOf(outletId))!.sendAttempted, isTrue);

    h.api.routes[orderPath(orderA)] = (_, _) => accepted(orderA, outletId);
    h.api.routes[orderPath(orderB)] = (_, _) => const FakeReply(502);
    await h.sync.sync(upOnly: true, manual: true);
    expect((await draftOf(outletB))!.sendAttempted, isTrue);
    expect((await draftOf(outletB))!.status, OrderDraftStatus.queued);
  });

  test('spec §20 No. 19: the server took it, the answer was lost, the worker '
      'took it back and sent it unchanged: the frozen body goes again, the '
      'server answers 200, one order', () async {
    await queued(outletId, orderA);
    final bodies = <Map<String, Object?>>[];
    var lost = true;
    h.api.routes[orderPath(orderA)] = (_, body) {
      bodies.add(body);
      if (lost) return const FakeReply.lost();
      return FakeReply(200, orderJson(orderA, outletId: outletId));
    };
    await h.sync.sync(upOnly: true);

    expect(await orders.unqueue(userId, outletId), isTrue);
    final draft = (await draftOf(outletId))!;
    expect((draft.id, draft.sendAttempted), (orderA, true));
    expect(
      await orders.queue(
        seen: draft,
        seenLines: await orders.lines(userId, outletId),
        body: {
          ...frozenBody(outletId),
          'created_on_device_at': '2026-10-16T12:00:00.000Z',
        },
        newId: () => orderB,
      ),
      isTrue,
    );
    lost = false;
    await h.sync.sync(upOnly: true, manual: true);

    expect(bodies, hasLength(2));
    expect(bodies.last, bodies.first);
    expect(bodies.last['created_on_device_at'], '2026-10-16T08:00:00.000Z');
    expect(await draftOf(outletId), isNull);
    expect((await orders.watchSent().first).single.order.id, orderA);
  });

  test('the mark of the send goes only once the answer is written: «Back to '
      'draft» never finds the accepted order still queued (ADR-0139 p. 3)', () async {
    await queued(outletId, orderA);
    h.api.routes[orderPath(orderA)] = (_, _) => accepted(orderA, outletId);
    final seen = <(String?, int)>[];
    final watch = h.db
        .customSelect(
          "SELECT (SELECT value FROM sync_state WHERE key = 'orders.sending') "
          'AS mark, (SELECT count(*) FROM order_drafts) AS drafts',
          readsFrom: {h.db.syncState, h.db.orderDrafts},
        )
        .watch()
        .listen(
          (rows) => seen.add((
            rows.single.read<String?>('mark'),
            rows.single.read<int>('drafts'),
          )),
        );
    addTearDown(watch.cancel);

    await h.sync.sync(upOnly: true);
    await pumpEventQueue();

    final marked = seen.indexWhere((s) => s.$1 == orderA);
    expect(marked, isNonNegative);
    final after = seen.skip(marked).firstWhere((s) => s.$1 == null);
    expect(after, (null, 0));
  });

  test('O-9: «Sync now» of the sign-out dialog (a manual session) sends a '
      'queued order not due yet', () async {
    await queued(outletId, orderA);
    await (h.db.update(h.db.outbox)).write(
      OutboxCompanion(
        attempts: const Value(2),
        nextAttemptAt: Value(h.clock.now.add(const Duration(hours: 1))),
      ),
    );
    h.api.routes[orderPath(orderA)] = (_, _) => accepted(orderA, outletId);

    await h.sync.sync(upOnly: true);
    expect(h.paths, isNot(contains(orderPath(orderA))));

    await h.sync.sync(manual: true);
    expect(await draftOf(outletId), isNull);
    expect(await orders.acceptedNumber(orderA), 41);
  });

  group('with the pull', () {
    late PullServer server;

    setUp(() {
      server = PullServer({...catalogPages()})
        ..orderSettings = orderSettingsJson();
      h.api.routes[pullPath] = (_, body) => server(body);
      h.api.routes[configPath(1)] = (_, _) =>
          FakeReply(200, jsonDecode(skuConfig()) as Map<String, Object?>);
    });

    test('409 of an order taken back after a lost answer: the server has it; '
        'no «Rejected», no new UUID, the stream brings it and closes the '
        'draft, also in a session only up (ADR-0139 p. 3)', () async {
      await h.sync.sync();
      await queued(outletId, orderA);
      await orders.updateDraft(
        userId,
        outletId,
        const OrderDraftsCompanion(sendAttempted: Value(true)),
      );
      h.api.routes[orderPath(orderA)] = (_, _) {
        server.pages[ordersStream] = [
          [orderJson(orderA, outletId: outletId, number: 52)],
        ];
        return const FakeReply(409, {
          'statusCode': 409,
          'error': 'Conflict',
          'message': 'The order differs',
          'code': 'conflict',
        });
      };

      await h.sync.sync(upOnly: true);

      expect(await draftOf(outletId), isNull);
      expect(await entries(), isEmpty);
      expect(await orders.acceptedNumber(orderA), 52);
    });

    test('409 after an unclear attempt while the stream does not bring the '
        'order yet: it stays queued and is asked again later', () async {
      await h.sync.sync();
      await queued(outletId, orderA);
      await orders.updateDraft(
        userId,
        outletId,
        const OrderDraftsCompanion(sendAttempted: Value(true)),
      );
      h.api.routes[orderPath(orderA)] = (_, _) => const FakeReply(409, {
        'statusCode': 409,
        'error': 'Conflict',
        'message': 'The order differs',
        'code': 'conflict',
      });

      await h.sync.sync(upOnly: true);

      final draft = (await draftOf(outletId))!;
      expect((draft.status, draft.rejection), (OrderDraftStatus.queued, null));
      expect((await entries()).single.lastError, 'on_server');
    });

    test('an order the stream brings under the UUID of a queued draft leaves '
        'the queue: the answer to it was lost (ADR-0139 p. 3)', () async {
      await queued(outletId, orderA);
      server.pages[ordersStream] = [
        [orderJson(orderA.toUpperCase(), outletId: outletId)],
      ];
      // The PUT never gets an answer.
      h.api.routes[orderPath(orderA)] = (_, _) => const FakeReply.offline();

      await h.sync.sync();

      expect(await draftOf(outletId), isNull);
      expect(await entries(), isEmpty);
      expect(await orders.acceptedNumber(orderA), 17);
    });

    test(
      'a change of the catalog keeps queued drafts (spec §20 No. 20)',
      () async {
        await queued(outletId, orderA);
        h.api.routes[orderPath(orderA)] = (_, _) => const FakeReply.offline();
        server.pages[pricesStream] = [
          [
            {
              'id': 'F1000000-0000-4000-8000-000000000001',
              'price_list_id': listBase,
              'product_id': 'p-1',
              'price': '9.99',
              'active': true,
            },
          ],
        ];

        await h.sync.sync();

        expect((await draftOf(outletId))!.status, OrderDraftStatus.queued);
        expect(
          jsonDecode((await draftOf(outletId))!.body!),
          frozenBody(outletId),
        );
      },
    );
  });
}
