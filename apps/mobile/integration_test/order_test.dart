// Integration test of task O.14 on a device or emulator against the API in containers
// (integration_test/stack.sh): an order sent without network waits in the outbox over a restart,
// is taken back, changed and sent again as exactly one order (O-4); after a lost answer it is
// never a second order (spec §20 No. 19); it waits over a sign-out for the same worker (O-9); an
// order the server refuses comes back «Rejected» with the reason and the field (O-5; RFC-7,
// ADR-0139). Task O.17: orders come and go with the switch and the flag (O-1), a full stock
// import takes a SKU out of the catalog but not out of the draft (O-2), the server's price wins
// (O-6). The directories of
// orders are imported by the test itself under the project admin, and orders are turned off again
// at the end: the other tests of the stand run without them.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/order_test.dart --dart-define-from-file=integration_test/stack.json
import 'package:dio/dio.dart' show RequestOptions;
import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/orders.dart';
import 'package:sfa/features/orders/order_send.dart';
import 'package:sfa/features/orders/order_snapshot.dart';
import 'package:sfa/ui/widgets/date_fields.dart' show isoDay;
import 'package:uuid/uuid.dart';

import 'sync_stack.dart';

/// The outlet `IT-1` of stack.sh and its SKU `IT-SKU-1`, `IT-SKU-2`.
const _directories = {
  'price-lists': 'external_code,name\nIT-PL,Base\n',
  'prices': 'price_list_code,product_code,price\nIT-PL,IT-SKU-1,2.50\nIT-PL,IT-SKU-2,3.00\n',
  'warehouses': 'external_code,name\nIT-WH,Main\n',
  'stock': 'warehouse_code,product_code,quantity\nIT-WH,IT-SKU-1,100\nIT-WH,IT-SKU-2,100\n',
  'counterparties': 'external_code,name\nIT-CP,Integration Buyer\n',
  'contracts':
      'external_code,name,outlet_code,counterparty_code,price_list_code,warehouse_code\n'
      'IT-C,Contract 1,IT-1,IT-CP,IT-PL,IT-WH\n',
};

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Stack stack;
  Server? server;
  late String project;
  late String user;
  late OrderData orders;
  // Far enough from today in any zone and from the closed day of another run.
  final delivery = isoDay(DateTime.now().add(const Duration(days: 5)));

  setUp(() async {
    stack = await Stack.create();
    server = await Server.signIn();
    project = await stack.projectId;
    user = await stack.userId;
    await server!.setOrders(project, true);
    await server!.setCanOrder(project, user, true);
    for (final MapEntry(:key, :value) in _directories.entries) {
      await server!.importOrderDirectory(project, key, value);
    }
    await server!.importOrderDirectory(
      project,
      'closed-days',
      'outlet_code,date,active\nIT-1,$delivery,false\n',
    );
    orders = OrderData(stack.db, FieldData(stack.db));
  });

  tearDown(() async {
    await server?.importOrderDirectory(
      project,
      'closed-days',
      'outlet_code,date,active\nIT-1,$delivery,false\n',
    );
    await server?.setCanOrder(project, user, false);
    await server?.setOrders(project, false);
    server?.close();
    server = null;
    await stack.dispose();
  });

  /// Every SKU of the stand in the draft with [quantity].
  Future<void> setQuantity(int quantity) async {
    final draft = (await orders.draft(user, outletId))!;
    final products = await stack.db.select(stack.db.products).get();
    await orders.saveLines(user, outletId, [
      for (final p in products)
        LineChange(
          productId: p.id,
          quantity: quantity,
          priceListId: draft.priceListId!,
        ),
    ]);
  }

  /// A complete draft of two lines at the outlet of the stand, as «Details» and the catalog leave
  /// it.
  Future<void> fillDraft() async {
    expect(await orders.catalogReady(), isTrue);
    final contract = (await orders.outletData(outletId)).activeContracts.single;
    await orders.openDraft(
      userId: user,
      projectId: project,
      outletId: outletId,
      newId: const Uuid().v4,
    );
    await orders.updateDraft(
      user,
      outletId,
      OrderDraftsCompanion(
        contractId: Value(contract.id.toLowerCase()),
        warehouseId: Value(contract.warehouseId!.toLowerCase()),
        priceListId: Value(contract.priceListId.toLowerCase()),
        deliveryDate: Value(delivery),
      ),
    );
    await setQuantity(2);
  }

  /// «Send» as the draft screen does it; the UUID of the order.
  Future<String> send() async {
    final snapshot = await OrderSnapshot.load(
      orders,
      FieldData(stack.db).outlet,
      userId: user,
      projectId: project,
      outletId: outletId,
      now: DateTime.now(),
    );
    expect(snapshot.sendable, isTrue);
    final view = snapshot.view!;
    final queued = await orders.queue(
      seen: view.draft,
      seenLines: [for (final l in view.lines) l.line],
      body: orderUploadBody(snapshot, now: DateTime.now()),
      newId: const Uuid().v4,
    );
    expect(queued, isTrue);
    return (await orders.draft(user, outletId))!.id;
  }

  Future<String> sendDraft() async {
    await fillDraft();
    return send();
  }

  Future<OrderDraftStatus?> status() async =>
      (await orders.draft(user, outletId))?.status;

  /// Quantities of the lines of [id] on the server.
  Future<List<int>> quantitiesOnServer(String id) async => [
    for (final l in (await server!.order(project, id))!['lines'] as List)
      (l as Map)['quantity'] as int,
  ];

  /// PUT of an order gets through, its answer does not.
  Break? loseOrderAnswer(RequestOptions r) =>
      r.method == 'PUT' && r.path.contains('/orders/') ? Break.answer : null;

  testWidgets('O-4: sent without network, restarted, taken back, changed and '
      'sent again: the server has exactly one order, the changed one', (
    tester,
  ) async {
    await stack.sync.sync();
    final before = await server!.orderIds(project, user);
    final id = await sendDraft();

    // A day without network: the order stays queued, also over a restart.
    stack.api.rule = (_) => Break.request;
    await stack.sync.sync();
    expect(await status(), OrderDraftStatus.queued);
    expect((await stack.sync.watchStatus().first).pendingOrders, 1);
    expect(await server!.order(project, id), isNull);
    stack = await stack.restart();
    orders = OrderData(stack.db, FieldData(stack.db));
    expect(await status(), OrderDraftStatus.queued);
    expect(await stack.outboxSize(), 1);

    // «Back to draft», a change, «Send» again: nothing reached the server, no warning.
    stack.api.rule = (_) => Break.request;
    expect(await orders.unqueue(user, outletId), isTrue);
    expect((await orders.draft(user, outletId))!.sendAttempted, isFalse);
    await setQuantity(3);
    expect(await send(), id);

    stack.api.rule = null;
    await stack.sync.sync(manual: true);
    expect(await orders.draft(user, outletId), isNull);
    expect(await stack.outboxSize(), 0);
    expect(await server!.orderIds(project, user), {...before, id});
    expect(await quantitiesOnServer(id), everyElement(3));
    expect((await orders.sentOrder(id))!.order.number, isPositive);
    expect((await stack.sync.watchStatus().first).pendingOrders, 0);
  });

  testWidgets('spec §20 No. 19: the answer is lost, the order is taken back '
      'and sent again: unchanged it is the same order (200), changed the '
      'server keeps the first and the stream closes the draft', (tester) async {
    await stack.sync.sync();
    final before = await server!.orderIds(project, user);

    // Unchanged: the frozen body goes again, the server answers 200.
    final first = await sendDraft();
    stack.api.rule = loseOrderAnswer;
    await stack.sync.sync(upOnly: true);
    expect(await server!.order(project, first), isNotNull);
    stack.api.rule = (_) => Break.request;
    expect(await orders.unqueue(user, outletId), isTrue);
    expect((await orders.draft(user, outletId))!.sendAttempted, isTrue);
    expect(await send(), first);
    stack.api.rule = null;
    await stack.sync.sync(upOnly: true, manual: true);
    expect(await status(), isNull);
    expect(await server!.orderIds(project, user), {...before, first});

    // Changed: the server has the UUID with the first body (409); no second order.
    final second = await sendDraft();
    stack.api.rule = loseOrderAnswer;
    await stack.sync.sync(upOnly: true);
    stack.api.rule = (_) => Break.request;
    expect(await orders.unqueue(user, outletId), isTrue);
    await setQuantity(5);
    expect(await send(), second);
    stack.api.rule = null;
    await stack.sync.sync(upOnly: true, manual: true);
    expect(await status(), isNull);
    expect(await stack.outboxSize(), 0);
    expect(await server!.orderIds(project, user), {...before, first, second});
    expect(await quantitiesOnServer(second), everyElement(2));
    expect((await orders.sentOrder(second))!.order.id.toLowerCase(), second);
  });

  testWidgets('O-9: a queued order stays over sign-out and goes once the same '
      'worker signs in again', (tester) async {
    await stack.sync.sync();
    final id = await sendDraft();
    stack.api.rule = (_) => Break.request;
    await stack.sync.sync();
    expect(await status(), OrderDraftStatus.queued);

    stack.api.rule = null;
    await stack.auth.logout();
    await stack.sync.sync();
    expect(await server!.order(project, id), isNull);
    expect(await stack.outboxSize(), 1);

    // Signed in again. The entry keeps the retry time of the attempt without network (RFC-1,
    // 5 s at first), which an automatic session waits for; «Sync now» sends it at once.
    await stack.auth.login(fieldWorker, password);
    await stack.sync.sync(manual: true);
    expect(await server!.order(project, id), isNotNull);
    expect(await status(), isNull);
  });

  testWidgets('O-5: the server refuses the order: «Rejected» with the reason '
      'and the field', (tester) async {
    await stack.sync.sync();
    // The outlet is closed on the delivery day on the server only: the phone does not know yet.
    await server!.importOrderDirectory(
      project,
      'closed-days',
      'outlet_code,date,active\nIT-1,$delivery,true\n',
    );
    final id = await sendDraft();
    await stack.sync.sync();

    final draft = (await orders.draft(user, outletId))!;
    expect(draft.status, OrderDraftStatus.rejected);
    expect(await stack.outboxSize(), 0);
    final refusal = OrderRefusal.of(draft)!;
    expect(refusal.code, 'delivery_date_closed');
    expect(refusal.fieldCauses.map((c) => c.field), contains('delivery_date'));
    expect(await server!.order(project, id), isNull);
    expect((await stack.sync.watchStatus().first).pendingOrders, 0);
  });

  testWidgets('O-1: orders come to the phone with «Can create orders» and go '
      'at the next sync without it or with orders off; accepted orders stay '
      'on the server', (tester) async {
    await stack.sync.sync();
    expect((await orders.settings()).enabled, isTrue);
    expect(await orders.catalogReady(), isTrue);
    final id = await sendDraft();
    await stack.sync.sync(manual: true);
    expect(await server!.order(project, id), isNotNull);

    await server!.setCanOrder(project, user, false);
    await stack.sync.sync(manual: true);
    expect((await orders.settings()).enabled, isFalse);

    await server!.setCanOrder(project, user, true);
    await server!.setOrders(project, false);
    await stack.sync.sync(manual: true);
    expect((await orders.settings()).enabled, isFalse);
    expect(await server!.order(project, id), isNotNull);

    await server!.setOrders(project, true);
    await stack.sync.sync(manual: true);
    expect((await orders.settings()).enabled, isTrue);
  });

  testWidgets('O-2: a full stock import without a SKU takes it out of the '
      'catalog of the warehouse at the next sync; the draft keeps its lines '
      '(spec R-DATA-4, R-DATA-5)', (tester) async {
    await stack.sync.sync();
    await fillDraft();
    final warehouse = (await orders.draft(user, outletId))!.warehouseId!;
    final before = await orders.catalogItems(warehouse);
    expect(before, hasLength(2));
    final gone = before.last.id;
    final kept = before.first.product.externalCode;

    await server!.importOrderDirectory(
      project,
      'stock',
      'warehouse_code,product_code,quantity\nIT-WH,$kept,100\n',
    );
    await stack.sync.sync(manual: true);
    final after = await orders.catalogItems(warehouse);
    expect([for (final i in after) i.product.externalCode], [kept]);
    expect(after.map((i) => i.id), isNot(contains(gone)));
    expect(await orders.lines(user, outletId), hasLength(2));
  });

  testWidgets('O-6: the price went up on the server before the order went: '
      '«Sent» shows the sum of the server and the phone total stays apart', (
    tester,
  ) async {
    await stack.sync.sync();
    // The phone prices two of each SKU at 2.50 and 3.00: 11.00.
    final id = await sendDraft();
    await server!.importOrderDirectory(
      project,
      'prices',
      'price_list_code,product_code,price\n'
          'IT-PL,IT-SKU-1,2.75\nIT-PL,IT-SKU-2,3.00\n',
    );
    await stack.sync.sync(manual: true);
    expect(await status(), isNull);
    final sent = (await orders.sentOrder(id))!.order;
    expect(num.parse(sent.totalSum), 11.5);
    expect(num.parse(sent.deviceTotalSum!), 11);
    expect(sent.pricesChanged, isTrue);
  });
}
