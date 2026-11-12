import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/orders.dart';
import 'package:sfa/features/orders/order_details_bloc.dart';
import 'package:sfa_config/sfa_config.dart' show DeliveryDateIssue;

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/orders.dart';

/// Task O.12: «Details» of an order draft (spec §6, §7; §20 No. 1–5, 28; scenarios O-7, O-8).
void main() {
  late Directory dir;
  late AppDatabase db;
  late OrderData orders;
  var now = DateTime.utc(2026, 11, 11, 9);
  var ids = 0;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_order_details_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'd4' * 32);
    await seedField(db);
    now = DateTime.utc(2026, 11, 11, 9);
    ids = 0;
    orders = OrderData(db, FieldData(db), clock: () => now);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Map<String, Object?> twoContracts({
    String? lastContract = contractC2,
    String? lastWarehouse = warehouseW2,
    List<String> closedDays = const [],
  }) => outletOrderDataJson(
    outletA,
    contracts: [
      contractJson(contractC1),
      contractJson(contractC2, priceList: listWholesale, warehouse: null),
    ],
    lastContract: lastContract,
    lastWarehouse: lastWarehouse,
    closedDays: closedDays,
  );

  Future<OrderDetailsBloc> open({String? visitId}) async {
    final bloc = OrderDetailsBloc(
      orders: orders,
      outlet: FieldData(db).outlet,
      userId: userId,
      projectId: projectId,
      outletId: outletA,
      newId: () => 'draft-${++ids}',
      clock: () => now,
      visitId: visitId,
    )..add(const DetailsOpened());
    await bloc.stream.firstWhere((s) => s.stage != DetailsStage.loading);
    return bloc;
  }

  /// Lets the bloc take the events added and the writes they cause.
  Future<OrderDetailsState> settled(OrderDetailsBloc bloc) async {
    for (var i = 0; i < 5; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 20));
    }
    return bloc.state;
  }

  test('No. 1: a new draft has the last contract and warehouse of the outlet '
      'prefilled; opening again returns the same draft', () async {
    await seedOrders(
      db,
      orders: orderSettingsJson(allowPriceListEdit: true),
      outlets: {outletA: twoContracts()},
    );
    final bloc = await open();
    final draft = bloc.state.draft!;
    expect(draft.contractId, contractC2);
    expect(draft.priceListId, listWholesale);
    expect(draft.warehouseId, warehouseW2);
    expect(draft.deliveryDate, isNull);
    await bloc.close();

    final again = await open();
    expect(again.state.draft!.id, draft.id);
    expect(await db.select(db.orderDrafts).get(), hasLength(1));
    await again.close();
  });

  test('No. 1: a last contract no longer active and a last warehouse no '
      'longer in the catalog are not prefilled', () async {
    await seedOrders(
      db,
      orders: orderSettingsJson(allowPriceListEdit: true),
      outlets: {
        outletA: outletOrderDataJson(
          outletA,
          contracts: [
            contractJson(contractC1),
            contractJson(contractC2, active: false),
          ],
          lastContract: contractC2,
          lastWarehouse: 'b1000000-0000-4000-8000-00000000dead',
        ),
      },
    );
    final bloc = await open();
    expect(bloc.state.draft!.contractId, isNull);
    expect(bloc.state.draft!.warehouseId, isNull);
    await bloc.close();
  });

  test('No. 2: with the price type locked, picking contract C sets its '
      'default price type, which cannot be changed', () async {
    await seedOrders(db, outlets: {outletA: twoContracts(lastContract: null)});
    final bloc = await open();
    // Locked: the first active contract is picked (spec §7.3).
    expect(bloc.state.draft!.contractId, contractC1);
    expect(bloc.state.draft!.priceListId, listBase);

    bloc.add(const ContractPicked(contractC2));
    var state = await settled(bloc);
    expect(state.draft!.contractId, contractC2);
    expect(state.draft!.priceListId, listWholesale);

    bloc.add(const PriceListPicked(listBase));
    state = await settled(bloc);
    expect(state.draft!.priceListId, listWholesale);
    await bloc.close();
  });

  test('No. 3: changing the contract or the price type keeps the lines with '
      'their price types and quantities', () async {
    await seedOrders(
      db,
      orders: orderSettingsJson(allowPriceListEdit: true),
      outlets: {outletA: twoContracts(lastContract: contractC1)},
    );
    final bloc = await open();
    await db
        .into(db.orderDraftLines)
        .insert(
          OrderDraftLinesCompanion.insert(
            userId: userId,
            outletId: outletA,
            productId: 'sku-1',
            quantity: 7,
            priceListId: listBase,
            position: 0,
          ),
        );

    bloc
      ..add(const ContractPicked(contractC2))
      ..add(const PriceListPicked(listWholesale));
    final state = await settled(bloc);

    expect(state.draft!.contractId, contractC2);
    expect(state.draft!.priceListId, listWholesale);
    final line = await db.select(db.orderDraftLines).getSingle();
    expect((line.quantity, line.priceListId), (7, listBase));
    await bloc.close();
  });

  test('No. 4: a stored delivery date now in the past is highlighted and the '
      'draft cannot be sent', () async {
    await seedOrders(db, outlets: {outletA: twoContracts()});
    final bloc = await open();
    bloc.add(const DeliveryDatePicked('2026-11-12'));
    var state = await settled(bloc);
    expect(state.dateIssue, isNull);
    await db
        .into(db.orderDraftLines)
        .insert(
          OrderDraftLinesCompanion.insert(
            userId: userId,
            outletId: outletA,
            productId: 'sku-1',
            quantity: 1,
            priceListId: listBase,
            position: 0,
          ),
        );
    state = await settled(bloc);
    expect(state.complete, isTrue);
    expect(state.sendable, isTrue);

    // Two days later the stored date is past.
    now = DateTime.utc(2026, 11, 13, 9);
    await bloc.close();
    final later = await open();
    expect(later.state.dateIssue, DeliveryDateIssue.notFuture);
    expect(later.state.complete, isTrue);
    expect(later.state.sendable, isFalse);
    await later.close();
  });

  test('No. 4: a closed day of the outlet makes the draft not sendable', () {
    final draft = OrderDraftRow(
      userId: userId,
      outletId: outletA,
      id: 'd1',
      projectId: projectId,
      contractId: contractC1,
      warehouseId: warehouseW1,
      priceListId: listBase,
      deliveryDate: '2026-11-14',
      promoParticipation: false,
      status: OrderDraftStatus.draft,
      sendAttempted: false,
      createdAt: now,
      updatedAt: now,
    );
    const settings = OrderSettings(enabled: true);
    bool sendable(List<String> closed) => draftSendable(
      draft,
      settings,
      today: '2026-11-11',
      closedDays: closed,
      lines: 1,
    );
    expect(sendable(const []), isTrue);
    expect(sendable(const ['2026-11-14']), isFalse);
    expect(
      draftSendable(
        draft,
        settings,
        today: '2026-11-11',
        closedDays: const [],
        lines: 0,
      ),
      isFalse,
    );
  });

  test('No. 5: incomplete details — «To products» says «Order details are not '
      'filled in», the draft cannot be sent', () async {
    await seedOrders(db, outlets: {outletA: twoContracts()});
    final bloc = await open();
    expect(bloc.state.complete, isFalse);
    expect(bloc.state.sendable, isFalse);

    bloc.add(const ToProductsTapped());
    var state = await settled(bloc);
    expect((state.notFilled, state.toProducts), (1, 0));

    bloc.add(const DeliveryDatePicked('2026-11-20'));
    await settled(bloc);
    bloc.add(const ToProductsTapped());
    state = await settled(bloc);
    expect(state.complete, isTrue);
    expect((state.notFilled, state.toProducts), (1, 1));
    await bloc.close();
  });

  test('a way of delivery is required only while the setting is on; it is '
      'prefilled with shipment', () async {
    await seedOrders(
      db,
      orders: orderSettingsJson(deliveryTypeEnabled: true),
      outlets: {outletA: twoContracts()},
    );
    final bloc = await open();
    expect(bloc.state.draft!.deliveryMethod, DeliveryMethod.shipment.name);
    bloc.add(const DeliveryMethodPicked(DeliveryMethod.pickup));
    final state = await settled(bloc);
    expect(state.draft!.deliveryMethod, 'pickup');
    final draft = state.draft!.copyWith(deliveryMethod: const Value(null));
    expect(
      detailsComplete(
        draft.copyWith(deliveryDate: const Value('2026-11-20')),
        const OrderSettings(deliveryTypeEnabled: true),
      ),
      isFalse,
    );
    expect(
      detailsComplete(
        draft.copyWith(deliveryDate: const Value('2026-11-20')),
        const OrderSettings(),
      ),
      isTrue,
    );
    await bloc.close();
  });

  test(
    'No. 28: the chosen contract removed from the outlet on the server — '
    'it is reset, the draft is not complete and the worker is told',
    () async {
      await seedOrders(
        db,
        orders: orderSettingsJson(allowPriceListEdit: true),
        outlets: {outletA: twoContracts()},
      );
      final bloc = await open();
      bloc.add(const DeliveryDatePicked('2026-11-20'));
      var state = await settled(bloc);
      expect(state.complete, isTrue);

      await putOutletData(
        db,
        outletA,
        outletOrderDataJson(outletA, contracts: [contractJson(contractC1)]),
      );
      state = await settled(bloc);

      expect(state.draft!.contractId, isNull);
      expect(state.complete, isFalse);
      expect(state.contractGone, 1);
      // Told once, not on every later change.
      bloc.add(const CommentTyped('Ring twice'));
      state = await settled(bloc);
      expect(state.contractGone, 1);
      await bloc.close();
    },
  );

  test('O-8: «today» is the date of the project zone, not of the phone; the '
      'earliest delivery date is the day after it', () async {
    // 00:30 of 12 November in Warsaw; 18:30 of 11 November at UTC−5.
    now = DateTime.utc(2026, 11, 11, 23, 30);
    await seedOrders(db, outlets: {outletA: twoContracts()});
    final bloc = await open();
    expect(bloc.state.today, '2026-11-12');
    expect(bloc.state.window.earliest, '2026-11-13');
    expect(bloc.state.window.latest, '2027-11-12');
    await bloc.close();

    await setOrderSettings(db, orderSettingsJson(), timezone: 'America/Bogota');
    final elsewhere = await open();
    expect(elsewhere.state.today, '2026-11-11');
    expect(elsewhere.state.window.earliest, '2026-11-12');
    await elsewhere.close();
  });

  test('O-7: opened from a visit, the draft remembers the visit; opened from '
      'the outlet card later, it is the same single draft', () async {
    await seedOrders(db, outlets: {outletA: twoContracts()});
    final fromVisit = await open(visitId: 'visit-1');
    final id = fromVisit.state.draft!.id;
    expect(fromVisit.state.draft!.visitId, 'visit-1');
    await fromVisit.close();

    final fromCard = await open();
    expect(fromCard.state.draft!.id, id);
    expect(await db.select(db.orderDrafts).get(), hasLength(1));
    await fromCard.close();
  });

  test('before the first sync of the order streams: «Order data» or «Store '
      'data is not available right now», nothing is prefilled', () async {
    await seedOrders(
      db,
      outlets: {outletA: twoContracts()},
      catalogReady: false,
    );
    var bloc = await open();
    expect(bloc.state.stage, DetailsStage.catalogUnavailable);
    expect(bloc.state.draft!.contractId, isNull);
    expect(bloc.state.editable, isFalse);
    await bloc.close();

    await db.delete(db.syncState).go();
    await seedOrders(
      db,
      outlets: {outletA: twoContracts()},
      outletDataReady: false,
    );
    bloc = await open();
    expect(bloc.state.stage, DetailsStage.outletUnavailable);
    await bloc.close();
  });

  test('No. 1: opened before the first sync of the order streams, the draft '
      'is prefilled once the data comes', () async {
    // Price type locked: without §7.1 the rules would take the first active contract (C1).
    await seedOrders(
      db,
      outlets: {outletA: twoContracts()},
      catalogReady: false,
    );
    final bloc = await open();
    expect(bloc.state.stage, DetailsStage.catalogUnavailable);
    expect(bloc.state.draft!.contractId, isNull);

    await seedOrders(db, outlets: {outletA: twoContracts()});
    final state = await settled(bloc);
    expect(state.stage, DetailsStage.ready);
    expect(state.draft!.contractId, contractC2);
    expect(state.draft!.priceListId, listWholesale);
    expect(state.draft!.warehouseId, warehouseW2);
    await bloc.close();
  });

  test('R-STORE-1: without the outlet data the comment, the discount and the '
      'way of delivery can be changed, the contract, the date and the '
      'promotion cannot', () async {
    await seedOrders(
      db,
      orders: orderSettingsJson(discountEdit: true, deliveryTypeEnabled: true),
      outlets: {outletA: twoContracts()},
      outletDataReady: false,
    );
    final bloc = await open();
    expect(bloc.state.stage, DetailsStage.outletUnavailable);
    expect(bloc.state.editable, isFalse);
    expect(bloc.state.freeEditable, isTrue);
    expect(bloc.state.noContracts, isFalse);

    bloc
      ..add(const CommentTyped(' call first '))
      ..add(const DiscountTyped('5'))
      ..add(const DeliveryMethodPicked(DeliveryMethod.pickup))
      ..add(const ContractPicked(contractC1))
      ..add(const DeliveryDatePicked('2026-11-20'));
    final state = await settled(bloc);
    expect(state.draft!.comment, 'call first');
    expect(state.draft!.discount, '5');
    expect(state.draft!.deliveryMethod, DeliveryMethod.pickup.name);
    expect(state.draft!.contractId, isNull);
    expect(state.draft!.deliveryDate, isNull);
    await bloc.close();
  });

  test('No. 4: a stored delivery date that became a closed day of the outlet '
      'is highlighted', () async {
    await seedOrders(db, outlets: {outletA: twoContracts()});
    final bloc = await open();
    bloc.add(const DeliveryDatePicked('2026-11-13'));
    var state = await settled(bloc);
    expect(state.draft!.deliveryDate, '2026-11-13');
    expect(state.dateIssue, isNull);

    await putOutletData(
      db,
      outletA,
      twoContracts(closedDays: const ['2026-11-13']),
    );
    state = await settled(bloc);
    expect(state.dateIssue, DeliveryDateIssue.closed);
    expect(state.sendable, isFalse);
    await bloc.close();
  });

  test('spec §7: a failed write keeps the stored value and counts a '
      '«Failed to save changes»', () async {
    await seedOrders(db, outlets: {outletA: twoContracts()});
    final failing = FailingOrders(db, FieldData(db), clock: () => now);
    orders = failing;
    final bloc = await open();
    await settled(bloc);
    final before = bloc.state.draft!;
    expect(bloc.state.saveFailed, 0);
    failing.failing = true;

    bloc.add(const CommentTyped('hello'));
    final state = await settled(bloc);
    expect(state.saveFailed, 1);
    expect(state.draft!.comment, before.comment);
    final stored = await db.select(db.orderDrafts).getSingle();
    expect(stored.comment, isNull);
    await bloc.close();
  });

  test('an outlet without contracts: «no contracts», nothing can be '
      'changed', () async {
    await seedOrders(
      db,
      outlets: {
        outletA: outletOrderDataJson(
          outletA,
          contracts: [contractJson(contractC1, active: false)],
        ),
      },
    );
    final bloc = await open();
    expect(bloc.state.noContracts, isTrue);
    expect(bloc.state.editable, isFalse);
    bloc.add(const DeliveryDatePicked('2026-11-20'));
    final state = await settled(bloc);
    expect(state.draft!.deliveryDate, isNull);
    await bloc.close();
  });

  test('discount «7,5» is stored as 7.5; «7.3» and «100» are refused and not '
      'stored; a comment is trimmed, spaces only is none', () async {
    await seedOrders(
      db,
      orders: orderSettingsJson(discountEdit: true),
      outlets: {outletA: twoContracts()},
    );
    final bloc = await open();
    bloc.add(const DiscountTyped('7,5'));
    var state = await settled(bloc);
    expect((state.draft!.discount, state.discountInvalid), ('7.5', false));
    for (final bad in ['7.3', '100']) {
      bloc.add(DiscountTyped(bad));
      state = await settled(bloc);
      expect((state.draft!.discount, state.discountInvalid), ('7.5', true));
    }

    bloc.add(const CommentTyped('  Back door  '));
    state = await settled(bloc);
    expect(state.draft!.comment, 'Back door');
    bloc.add(const CommentTyped('   '));
    state = await settled(bloc);
    expect(state.draft!.comment, isNull);
    await bloc.close();
  });

  test('promotions: only those running today are offered', () async {
    await seedOrders(
      db,
      orders: orderSettingsJson(promoEnabled: true),
      outlets: {
        outletA: outletOrderDataJson(
          outletA,
          promos: [
            {
              'id': 'p1',
              'name': 'Autumn',
              'starts_on': '2026-11-01',
              'ends_on': '2026-11-30',
            },
            {
              'id': 'p2',
              'name': 'Winter',
              'starts_on': '2026-12-01',
              'ends_on': '2026-12-31',
            },
          ],
        ),
      },
    );
    final bloc = await open();
    expect(bloc.state.promos.map((p) => p.id), ['p1']);
    bloc.add(const PromoPicked('p1'));
    final state = await settled(bloc);
    expect(state.draft!.promoId, 'p1');
    await bloc.close();
  });
}
