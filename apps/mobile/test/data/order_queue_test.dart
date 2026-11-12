import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/api/generated/models/sync_order.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/orders.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/orders.dart';

/// Task O.14 (RFC-7 «Состояния», ADR-0139): «Send», «Back to draft», deleting drafts and «Sent» in
/// [OrderData].
void main() {
  late Directory dir;
  late AppDatabase db;
  late OrderData orders;
  final product = sku(1);

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_order_queue_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'a7' * 32);
    await seedField(db);
    await seedOrders(db, outlets: {outletA: outletOrderDataJson(outletA)});
    await putProduct(db, product, 'Aqua');
    await putPrice(db, product, listBase, '2.50');
    await putStock(db, product, 10);
    orders = OrderData(
      db,
      FieldData(db),
      clock: () => DateTime.utc(2026, 11, 11, 9),
    );
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<OrderDraftRow> draft() async => (await orders.draft(userId, outletA))!;

  Future<List<OutboxRow>> entries() => db.select(db.outbox).get();

  Future<bool> send({String Function()? newId}) async {
    final d = await draft();
    return orders.queue(
      seen: d,
      seenLines: await orders.lines(userId, outletA),
      body: const {'outlet_id': outletA, 'lines': <Object?>[]},
      newId: newId ?? () => 'new-id',
    );
  }

  Future<void> setSending(String? id) => db
      .into(db.syncState)
      .insertOnConflictUpdate(
        SyncStateCompanion.insert(
          key: SyncState.orderSending,
          value: Value(id),
        ),
      );

  test('«Send» freezes the body and queues the order in one step; it fires '
      'the trigger', () async {
    await putDraft(db, outletId: outletA);
    await putLine(db, outletId: outletA, product: product, quantity: 2);
    final fired = orders.queuedEvents.first;

    expect(await send(), isTrue);

    await fired;
    final d = await draft();
    expect(d.status, OrderDraftStatus.queued);
    expect(d.id, 'draft-$outletA');
    expect(jsonDecode(d.body!), {'outlet_id': outletA, 'lines': <Object?>[]});
    final entry = (await entries()).single;
    expect((entry.kind, entry.entityId), (OutboxKind.order, d.id));
    // A queued order is not sent twice.
    expect(await send(), isFalse);
    expect(await entries(), hasLength(1));
  });

  test(
    '«Send» does nothing when the draft changed after the worker saw it',
    () async {
      await putDraft(db, outletId: outletA);
      await putLine(db, outletId: outletA, product: product, quantity: 2);
      final seen = await draft();
      final seenLines = await orders.lines(userId, outletA);
      await putLine(db, outletId: outletA, product: product, quantity: 3);

      expect(
        await orders.queue(
          seen: seen,
          seenLines: seenLines,
          body: const {},
          newId: () => 'x',
        ),
        isFalse,
      );
      expect((await draft()).status, OrderDraftStatus.draft);
      expect(await entries(), isEmpty);
    },
  );

  test('a rejected order goes again under a new UUID, without the old '
      'refusal (spec §12.1)', () async {
    await putDraft(db, outletId: outletA);
    await putLine(db, outletId: outletA, product: product, quantity: 2);
    await orders.updateDraft(
      userId,
      outletA,
      OrderDraftsCompanion(
        status: const Value(OrderDraftStatus.rejected),
        rejection: Value(const OrderRefusal('validation').toJson()),
        sendAttempted: const Value(true),
      ),
    );

    expect(await send(newId: () => 'second-uuid'), isTrue);

    final d = await draft();
    expect(
      (d.id, d.status, d.rejection, d.sendAttempted),
      ('second-uuid', OrderDraftStatus.queued, null, false),
    );
    expect((await entries()).single.entityId, 'second-uuid');
  });

  test('«Back to draft» takes the order out of the queue, keeps its UUID and '
      'the frozen body; an attempt the sync marked unclear stays marked '
      '(ADR-0139 p. 3)', () async {
    await putDraft(db, outletId: outletA);
    await putLine(db, outletId: outletA, product: product, quantity: 2);
    await send();
    final frozen = (await draft()).body;

    // Attempts without the network say nothing about the server.
    await (db.update(db.outbox))
        .write(const OutboxCompanion(attempts: Value(3)));
    expect(await orders.unqueue(userId, outletA), isTrue);
    var d = await draft();
    expect(
      (d.status, d.id, d.body, d.sendAttempted),
      (OrderDraftStatus.draft, 'draft-$outletA', frozen, false),
    );
    expect(await entries(), isEmpty);
    expect(await orders.unqueue(userId, outletA), isFalse);

    await send();
    await orders.updateDraft(
      userId,
      outletA,
      const OrderDraftsCompanion(sendAttempted: Value(true)),
    );
    expect(await orders.unqueue(userId, outletA), isTrue);
    d = await draft();
    // Same UUID: should the server have it, the next pull takes the draft away.
    expect((d.id, d.sendAttempted), ('draft-$outletA', true));
  });

  test(
    'sent again unchanged, the order goes with its earlier body, the '
    'moment of «Send» too; changed, with a new one (ADR-0139 p. 3)',
    () async {
      await putDraft(db, outletId: outletA);
      await putLine(db, outletId: outletA, product: product, quantity: 2);
      Future<bool> sendAt(String at, int quantity) async => orders.queue(
        seen: await draft(),
        seenLines: await orders.lines(userId, outletA),
        body: {
          'outlet_id': outletA,
          'created_on_device_at': at,
          'lines': [
            {'product_id': product, 'quantity': quantity},
          ],
        },
        newId: () => 'new-id',
      );
      expect(await sendAt('2026-11-11T10:00:00Z', 2), isTrue);
      final first = (await draft()).body;
      await orders.unqueue(userId, outletA);

      expect(await sendAt('2026-11-11T12:00:00Z', 2), isTrue);
      expect((await draft()).body, first);
      await orders.unqueue(userId, outletA);

      expect(await sendAt('2026-11-11T13:00:00Z', 5), isTrue);
      final changed = jsonDecode((await draft()).body!) as Map;
      expect(changed['created_on_device_at'], '2026-11-11T13:00:00Z');
      expect((await draft()).id, 'draft-$outletA');

      // Rejected: a new order, a new body.
      await orders.updateDraft(
        userId,
        outletA,
        const OrderDraftsCompanion(status: Value(OrderDraftStatus.rejected)),
      );
      expect(await sendAt('2026-11-11T14:00:00Z', 5), isTrue);
      final again = await draft();
      expect(again.id, 'new-id');
      expect(
        jsonDecode(again.body!)['created_on_device_at'],
        '2026-11-11T14:00:00Z',
      );
    },
  );

  test('a stored body that is not JSON is not reused', () async {
    await putDraft(db, outletId: outletA);
    await orders.updateDraft(
      userId,
      outletA,
      const OrderDraftsCompanion(body: Value('not json')),
    );
    expect(await send(), isTrue);
    expect(
      jsonDecode((await draft()).body!),
      containsPair('outlet_id', outletA),
    );
    await orders.unqueue(userId, outletA);
    await orders.updateDraft(
      userId,
      outletA,
      const OrderDraftsCompanion(body: Value('[1]')),
    );
    expect(await send(), isTrue);
    expect(jsonDecode((await draft()).body!), isA<Map>());
  });

  test('«Back to draft» waits while the send of the order is in flight '
      '(RFC-7)', () async {
    await putDraft(db, outletId: outletA);
    await putLine(db, outletId: outletA, product: product, quantity: 2);
    await send();
    await setSending('draft-$outletA');

    expect(await orders.unqueue(userId, outletA), isFalse);
    expect((await draft()).status, OrderDraftStatus.queued);
    expect(await orders.sendingOrder(), 'draft-$outletA');

    await setSending(null);
    expect(await orders.unqueue(userId, outletA), isTrue);
  });

  test(
    'deleting: a draft and a rejected one go with their lines, a queued '
    'order stays; the catalog is not touched (spec §6.4, §20 No. 30)',
    () async {
      await putDraft(db, outletId: outletA);
      await putLine(db, outletId: outletA, product: product, quantity: 2);
      await putDraft(db, outletId: outletB);
      await orders.updateDraft(
        userId,
        outletB,
        const OrderDraftsCompanion(status: Value(OrderDraftStatus.rejected)),
      );
      const outletC = '55555555-5555-4555-8555-555555555555';
      await putDraft(db, outletId: outletC);
      await orders.updateDraft(
        userId,
        outletC,
        const OrderDraftsCompanion(status: Value(OrderDraftStatus.queued)),
      );

      expect(await orders.deleteDraft(userId, outletC), isFalse);
      expect(await orders.deleteAllDrafts(userId), 2);

      expect((await db.select(db.orderDrafts).get()).map((d) => d.outletId), [
        outletC,
      ]);
      expect(await db.select(db.orderDraftLines).get(), isEmpty);
      expect(await db.select(db.products).get(), hasLength(1));
      expect(await db.select(db.prices).get(), hasLength(1));
      expect(await db.select(db.priceLists).get(), hasLength(2));

      await putDraft(db, outletId: outletA);
      expect(await orders.deleteDraft(userId, outletA), isTrue);
      expect(await orders.draft(userId, outletA), isNull);
      expect(await orders.deleteDraft(userId, outletA), isFalse);
    },
  );

  test('another user signing in keeps the queued orders of the previous one '
      'until they send them, their drafts go (ADR-0021 p. 8)', () async {
    await putDraft(db, outletId: outletA);
    await putLine(db, outletId: outletA, product: product, quantity: 2);
    await putDraft(db, outletId: outletB);
    await putLine(db, outletId: outletB, product: product, quantity: 1);
    await send();

    await db.saveSession(
      const UserRow(id: 'u2', name: 'Other', email: 'o@example.test'),
      const ProjectRow(id: projectId, name: 'Demo Merch'),
    );

    final left = await db.select(db.orderDrafts).get();
    expect(
      [for (final d in left) (d.outletId, d.status)],
      [(outletA, OrderDraftStatus.queued)],
    );
    expect(
      (await db.select(db.orderDraftLines).get()).single.outletId,
      outletA,
    );
    expect(await entries(), hasLength(1));
  });

  test('«Sent»: accepted orders, the latest first, with their outlet; one '
      'that does not parse is left out', () async {
    Future<void> put(String id, String accepted, {String? record}) => db
        .into(db.orders)
        .insert(
          OrdersCompanion.insert(
            id: id,
            number: id.length,
            outletId: outletA,
            acceptedAt: DateTime.parse(accepted),
            record:
                record ??
                jsonEncode(
                  orderJson(id, outletId: outletA, acceptedAt: accepted),
                ),
          ),
        );
    await put('o-1', '2026-11-10T09:00:00Z');
    await put('o-22', '2026-11-11T09:00:00Z');
    await put('o-333', '2026-11-11T10:00:00Z', record: '{"id": 1}');

    final sent = await orders.watchSent().first;

    expect([for (final s in sent) s.order.id], ['o-22', 'o-1']);
    expect(sent.first.outlet?.name, 'Corner Shop');
    expect((await orders.sentOrder('o-1'))!.order.number, 17);
    expect(await orders.sentOrder('o-333'), isNull);
    expect(await orders.sentOrder('missing'), isNull);
    expect(await orders.acceptedNumber('O-1'), 3);
    final names = await orders.names(products: [product.toUpperCase()]);
    expect(names[product], 'Aqua');
    expect(names[listBase], 'Base');
    expect(names[warehouseW1], 'Main');
  });

  group('the lines and totals of a sent order (spec §13.3)', () {
    SyncOrder order({List<Map<String, Object?>> finalLines = const []}) =>
        SyncOrder.fromJson({
          ...orderJson('o-1', outletId: outletA),
          'final_lines': finalLines,
        });

    test('the pre-order lines with the discounted price', () {
      final lines = SentLine.of(order());
      expect(lines.single.unitPrice, '60.00');
      expect(lines.single.productId, 'bbbbbbbb-0000-4000-8000-000000000001');
    });

    test('the final lines of the accounting system win (spec §20 No. 22)', () {
      final lines = SentLine.of(
        order(
          finalLines: [
            {
              'product_id': 'P-2',
              'quantity': 3,
              'discount_percent': '5',
              'unit_price': '85.5000',
              'line_sum': '256.5000',
              'vat': '46.2500',
              'weight_kg': '1.500',
            },
            {
              'product_id': 'p-3',
              'quantity': 1,
              'discount_percent': null,
              'unit_price': '10',
              'line_sum': '10',
              'vat': '1.87',
              'weight_kg': '0.25',
            },
          ],
        ),
      );
      expect([for (final l in lines) l.productId], ['p-2', 'p-3']);
      // No. 23: the sum is the server's, the discount is not applied again.
      expect(lines.first.sum, '256.5000');
      final totals = sentTotals(lines);
      expect(totals.quantity, 4);
      expect(totals.sum, '266.5000');
      expect(totals.vat, '48.1200');
      expect(totals.weightKg, '1.750');
    });
  });

  test('decimals of the server: added exactly, shown with the digits of the '
      'currency, weight without trailing zeros', () {
    expect(addDecimals(['0.1', '0.2']), '0.3');
    expect(addDecimals(['-1.5', '1', 'x']), '-0.5');
    expect(addDecimals([]), '0');
    expect(decimalDigits('113.7600', 2), '113.76');
    expect(decimalDigits('2.005', 2), '2.01');
    expect(decimalDigits('7', 2), '7.00');
    expect(decimalDigits('12.5', 0), '13');
    expect(decimalDigits('n/a', 2), 'n/a');
    expect(trimDecimal('62.400'), '62.4');
    expect(trimDecimal('5.000'), '5');
    expect(trimDecimal('12'), '12');
  });

  test(
    'a refusal is kept and read back; a broken one is a generic refusal',
    () {
      OrderDraftRow row(OrderDraftStatus status, String? rejection) =>
          OrderDraftRow(
            userId: userId,
            outletId: outletA,
            id: 'd',
            projectId: projectId,
            promoParticipation: false,
            status: status,
            rejection: rejection,
            sendAttempted: false,
            createdAt: DateTime.utc(2026),
            updatedAt: DateTime.utc(2026),
          );
      const refusal = OrderRefusal('no_price', [
        RefusalCause(
          field: 'price_list_id',
          productId: 'p-1',
          code: 'no_price',
        ),
        RefusalCause(field: 'delivery_date', code: 'closed'),
      ]);
      final back = OrderRefusal.of(
        row(OrderDraftStatus.rejected, refusal.toJson()),
      )!;
      expect(back.code, 'no_price');
      expect(back.lineCauses('p-1').single.field, 'price_list_id');
      expect(back.fieldCauses.single.code, 'closed');
      expect(OrderRefusal.of(row(OrderDraftStatus.rejected, '{')), isNotNull);
      expect(
        OrderRefusal.of(row(OrderDraftStatus.rejected, null))!.code,
        'unknown',
      );
      expect(
        OrderRefusal.of(row(OrderDraftStatus.draft, refusal.toJson())),
        isNull,
      );
    },
  );
}
