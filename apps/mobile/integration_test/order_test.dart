// Integration test of task O.14 on a device or emulator against the API in containers
// (integration_test/stack.sh): an order sent without network waits in the outbox and reaches the
// server once the network is back, once even after a lost answer; an order the server refuses
// comes back «Rejected» with the reason and the field (RFC-7, ADR-0139). The directories of
// orders are imported by the test itself under the project admin, and orders are turned off again
// at the end: the other tests of the stand run without them.
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/order_test.dart --dart-define-from-file=integration_test/stack.json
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

  /// A complete draft of two lines at the outlet of the stand, as «Details» and the catalog leave
  /// it, then «Send» as the draft screen does it.
  Future<String> sendDraft() async {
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
    final products = await stack.db.select(stack.db.products).get();
    await orders.saveLines(user, outletId, [
      for (final p in products)
        LineChange(
          productId: p.id,
          quantity: 2,
          priceListId: contract.priceListId.toLowerCase(),
        ),
    ]);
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
    return view.draft.id;
  }

  testWidgets('O-4: sent without network, the order waits in the queue and '
      'reaches the server once, also after a lost answer', (tester) async {
    await stack.sync.sync();
    final id = await sendDraft();

    // A day without network: the order stays queued.
    stack.api.rule = (_) => Break.request;
    await stack.sync.sync();
    expect(
      (await orders.draft(user, outletId))!.status,
      OrderDraftStatus.queued,
    );
    expect(await stack.outboxSize(), 1);
    expect(await server!.order(project, id), isNull);
    var status = await stack.sync.watchStatus().first;
    expect(status.pendingOrders, 1);

    // The network is back, the answer of the first PUT is lost: the server took the order.
    stack.api.rule = (r) =>
        r.method == 'PUT' && r.path.contains('/orders/') ? Break.answer : null;
    await stack.sync.sync(manual: true);
    expect(await server!.order(project, id), isNotNull);
    expect(
      (await orders.draft(user, outletId))!.status,
      OrderDraftStatus.queued,
    );

    // The repeat with the same body is the same order: one number, the draft gone, «Sent».
    stack.api.rule = null;
    await stack.sync.sync(manual: true);
    expect(await orders.draft(user, outletId), isNull);
    expect(await stack.outboxSize(), 0);
    final sent = (await orders.sentOrder(id))!;
    final onServer = (await server!.order(project, id))!;
    expect(onServer['number'], sent.order.number);
    status = await stack.sync.watchStatus().first;
    expect(status.pendingOrders, 0);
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
}
