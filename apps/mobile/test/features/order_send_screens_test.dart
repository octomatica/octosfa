import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/orders.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/features/orders/order_entry.dart';
import 'package:sfa/features/orders/order_send.dart';
import 'package:sfa/features/orders/order_snapshot.dart';
import 'package:sfa/features/upload/upload_screen.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/orders.dart';

/// Task O.14 (RFC-4 «Заказы», ADR-0139): «Send», «Queued», «Back to draft», «Rejected», deleting
/// drafts, «Sent» and the sent order; scenarios O-4, O-5; spec §20 No. 17, 21, 22, 30, 31.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late OrderData orders;
  late StreamController<SyncStatus> status;
  late int upTriggers;
  final now = DateTime.utc(2026, 11, 11, 9);
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );
  final aqua = sku(1);
  final cola = sku(2);

  Future<void> seedDraft({String outlet = outletA}) async {
    await putDraft(db, outletId: outlet);
    await putLine(db, outletId: outlet, product: aqua, quantity: 4);
    await putLine(
      db,
      outletId: outlet,
      product: cola,
      quantity: 2,
      position: 1,
    );
  }

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_order_send_screens_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c4' * 32);
    work = fieldWork(db, dir, clock: () => now, orders: true);
    orders = work.orders!;
    status = StreamController<SyncStatus>.broadcast();
    upTriggers = 0;
    await seedField(db);
    await seedOrders(
      db,
      outlets: {
        outletA: outletOrderDataJson(outletA),
        outletB: outletOrderDataJson(outletB),
      },
    );
    await putProduct(db, aqua, 'Aqua 0.5');
    await putProduct(db, cola, 'Cola 1 l');
    await putPrice(db, aqua, listBase, '2.50');
    await putPrice(db, cola, listBase, '3.00');
    await putStock(db, aqua, 240);
    await putStock(db, cola, 30);
  });

  tearDown(() async {
    await status.close();
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<T> io<T>(WidgetTester tester, Future<T> Function() run) async =>
      (await tester.runAsync(run)) as T;

  Future<void> pump(WidgetTester tester, Widget home, {Locale? locale}) async {
    tester.view.physicalSize = const Size(1200, 2800);
    tester.view.devicePixelRatio = 1.5;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MaterialApp(
        locale: locale,
        localizationsDelegates: AppLocalization.delegates,
        supportedLocales: AppLocalization.locales,
        theme: SfaTheme.light(),
        home: home,
      ),
    );
    await tester.pumpAndSettle();
  }

  /// The draft screen of [outletA] over an empty page.
  Future<void> showDraft(WidgetTester tester) async {
    await pump(
      tester,
      Builder(
        builder: (context) => Scaffold(
          body: TextButton(
            key: const Key('open'),
            onPressed: () => openOrder(
              context,
              userId: userId,
              projectId: projectId,
              work: work,
              outletId: outletA,
            ),
            child: const SizedBox.square(dimension: 48),
          ),
        ),
      ),
    );
    await tester.tap(find.byKey(const Key('open')));
    await tester.pumpAndSettle();
  }

  Future<void> showHome(WidgetTester tester, {Locale? locale}) => pump(
    tester,
    HomeScreen(
      session: session,
      work: work,
      sync: SyncControls(
        watchStatus: () => status.stream,
        syncNow: () async {},
        visitCompleted: () async => upTriggers++,
      ),
    ),
    locale: locale,
  );

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)).first);
    await tester.tap(find.byKey(Key(key)).first);
    await tester.pumpAndSettle();
  }

  Future<void> settle(WidgetTester tester) async {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 50)),
    );
    await tester.pumpAndSettle();
  }

  Future<OrderDraftRow?> draftA() => orders.draft(userId, outletA);

  Future<void> reject(WidgetTester tester, OrderRefusal refusal) => io(
    tester,
    () => orders.updateDraft(
      userId,
      outletA,
      OrderDraftsCompanion(
        status: const Value(OrderDraftStatus.rejected),
        rejection: Value(refusal.toJson()),
        body: Value(jsonEncode({'delivery_date': '2026-11-14'})),
      ),
    ),
  );

  FilledButton sendButton(WidgetTester tester) =>
      tester.widget<FilledButton>(find.byKey(const Key('order.send')));

  group('the body of «Send» (spec §12.1)', () {
    Future<OrderSnapshot> snapshot() => OrderSnapshot.load(
      orders,
      work.data.outlet,
      userId: userId,
      projectId: projectId,
      outletId: outletA,
      now: now,
    );

    test(
      'fields of settings that are off never go; no prices of lines',
      () async {
        await seedDraft();
        await orders.updateDraft(
          userId,
          outletA,
          const OrderDraftsCompanion(
            discount: Value('5'),
            deliveryMethod: Value('pickup'),
            promoId: Value('promo-1'),
            promoParticipation: Value(true),
            comment: Value('Back door'),
          ),
        );
        await putLine(
          db,
          outletId: outletA,
          product: aqua,
          quantity: 4,
          discount: '2.5',
        );

        final body = orderUploadBody(await snapshot(), now: now);

        expect(body, {
          'outlet_id': outletA,
          'contract_id': contractC1,
          'warehouse_id': warehouseW1,
          'price_list_id': listBase,
          'delivery_date': '2026-11-13',
          'promo_participation': true,
          'comment': 'Back door',
          'created_on_device_at': '2026-11-11T09:00:00.000Z',
          // 4 × 2.50 + 2 × 3.00
          'device_total_sum': '16.00',
          'lines': [
            {'product_id': aqua, 'quantity': 4, 'price_list_id': listBase},
            {'product_id': cola, 'quantity': 2, 'price_list_id': listBase},
          ],
        });
      },
    );

    test(
      'fields of settings that are on go; a zero discount does not',
      () async {
        await setOrderSettings(
          db,
          orderSettingsJson(
            discountEdit: true,
            deliveryTypeEnabled: true,
            promoEnabled: true,
          ),
        );
        await seedDraft();
        await orders.updateDraft(
          userId,
          outletA,
          const OrderDraftsCompanion(
            discount: Value('5'),
            deliveryMethod: Value('pickup'),
            promoId: Value('promo-1'),
            promoParticipation: Value(true),
          ),
        );
        await putLine(
          db,
          outletId: outletA,
          product: cola,
          quantity: 2,
          discount: '0',
          position: 1,
        );
        await putLine(
          db,
          outletId: outletA,
          product: aqua,
          quantity: 4,
          discount: '2.5',
        );

        final body = orderUploadBody(
          await snapshot(),
          now: now,
          visitId: 'visit-1',
        );

        expect(body['visit_id'], 'visit-1');
        expect(body['delivery_method'], 'pickup');
        expect(body['promo_id'], 'promo-1');
        expect(body['promo_participation'], isFalse);
        expect(body['discount_percent'], '5');
        expect(body['lines'], [
          {
            'product_id': aqua,
            'quantity': 4,
            'price_list_id': listBase,
            'discount_percent': '2.5',
          },
          {'product_id': cola, 'quantity': 2, 'price_list_id': listBase},
        ]);
      },
    );

    test('a visit takes the order while open or finished today in the zone '
        'of the project (ADR-0137 p. 4)', () {
      const settings = OrderSettings(enabled: true, timezone: 'Europe/Warsaw');
      VisitRow visit(
        VisitStatus status, {
        DateTime? finished,
        DateTime? cancelled,
      }) => VisitRow(
        id: 'v',
        userId: userId,
        projectId: projectId,
        outletId: outletA,
        configVersion: 1,
        templateKey: 't',
        revision: 1,
        status: status,
        startedAt: finished ?? now,
        finishedAt: finished,
        cancelledAt: cancelled,
      );
      expect(visitTakesOrder(null, settings, '2026-11-11'), isFalse);
      expect(
        visitTakesOrder(visit(VisitStatus.draft), settings, '2026-11-11'),
        isTrue,
      );
      // 23:30 UTC on the 10th is 00:30 on the 11th in Warsaw.
      expect(
        visitTakesOrder(
          visit(
            VisitStatus.completed,
            finished: DateTime.utc(2026, 11, 10, 23, 30),
          ),
          settings,
          '2026-11-11',
        ),
        isTrue,
      );
      expect(
        visitTakesOrder(
          visit(VisitStatus.accepted, finished: DateTime.utc(2026, 11, 10, 12)),
          settings,
          '2026-11-11',
        ),
        isFalse,
      );
      expect(
        visitTakesOrder(
          visit(VisitStatus.completed, finished: now, cancelled: now),
          settings,
          '2026-11-11',
        ),
        isFalse,
      );
      expect(
        visitTakesOrder(visit(VisitStatus.completed), settings, '2026-11-11'),
        isFalse,
      );
      expect(
        visitTakesOrder(
          visit(VisitStatus.completed, finished: now),
          const OrderSettings(enabled: true),
          orderToday(const OrderSettings(), now),
        ),
        isTrue,
      );
    });
  });

  testScreens('O-4: «Send» queues the order: read only with «Back to draft», '
      'which makes it a draft again; sent again it goes with the change', (
    tester,
  ) async {
    await seedDraft();
    await showDraft(tester);
    expect(sendButton(tester).onPressed, isNotNull);
    expect(find.byKey(const Key('order.menu')), findsOneWidget);

    await tapKey(tester, 'order.send');
    await settle(tester);

    expect(find.byKey(const Key('order.queued_saved')), findsOneWidget);
    expect(find.byKey(const Key('order.queued_banner')), findsOneWidget);
    expect(find.text('Queued'), findsOneWidget);
    expect(find.byKey(const Key('order.send')), findsNothing);
    expect(find.byKey(const Key('order.add_products')), findsNothing);
    expect(find.byKey(const Key('order.menu')), findsNothing);
    expect(
      tester.widget<Dismissible>(find.byKey(Key('order.line.$aqua'))).direction,
      DismissDirection.none,
    );
    final queued = (await io(tester, draftA))!;
    expect(queued.status, OrderDraftStatus.queued);
    expect(jsonDecode(queued.body!)['lines'], hasLength(2));
    expect(await io(tester, () => db.select(db.outbox).get()), hasLength(1));

    await tapKey(tester, 'order.unqueue');
    await settle(tester);

    expect(find.byKey(const Key('order.queued_banner')), findsNothing);
    expect(find.byKey(const Key('order.send')), findsOneWidget);
    expect((await io(tester, draftA))!.status, OrderDraftStatus.draft);
    expect(await io(tester, () => db.select(db.outbox).get()), isEmpty);

    await io(
      tester,
      () => orders.saveLines(userId, outletA, [
        LineChange(productId: aqua, quantity: 6, priceListId: listBase),
      ]),
    );
    await settle(tester);
    await tapKey(tester, 'order.send');
    await settle(tester);
    final body = jsonDecode((await io(tester, draftA))!.body!) as Map;
    expect((body['lines'] as List).first, containsPair('quantity', 6));
  });

  testScreens('«Back to draft» waits while the send is in flight', (
    tester,
  ) async {
    await seedDraft();
    await showDraft(tester);
    await tapKey(tester, 'order.send');
    await io(
      tester,
      () => db
          .into(db.syncState)
          .insertOnConflictUpdate(
            SyncStateCompanion.insert(
              key: SyncState.orderSending,
              value: Value('draft-$outletA'),
            ),
          ),
    );
    await settle(tester);

    expect(
      tester
          .widget<OutlinedButton>(find.byKey(const Key('order.unqueue')))
          .onPressed,
      isNull,
    );
    expect(find.text('Sending…'), findsOneWidget);
  });

  testScreens('the server accepted the order while its screen was open: it '
      'closes with «Order sent (No. N)» (spec §12.2, §20 No. 21)', (
    tester,
  ) async {
    await seedDraft();
    await showDraft(tester);
    await tapKey(tester, 'order.send');
    await settle(tester);

    await io(tester, () async {
      await db
          .into(db.orders)
          .insert(
            OrdersCompanion.insert(
              id: 'draft-$outletA',
              number: 41,
              outletId: outletA,
              acceptedAt: now,
              record: jsonEncode(
                orderJson('draft-$outletA', outletId: outletA, number: 41),
              ),
            ),
          );
      await (db.delete(db.orderDraftLines)).go();
      await (db.delete(db.orderDrafts)).go();
    });
    await settle(tester);

    expect(find.byKey(const Key('order.draft')), findsNothing);
    expect(find.text('Order sent (No. 41)'), findsOneWidget);
  });

  testScreens('O-5: «Rejected» — the reason in a red banner, the field and the '
      'line the server named, «Send again» with a new UUID (spec §20 No. 17)', (
    tester,
  ) async {
    await seedDraft();
    await showDraft(tester);
    await reject(
      tester,
      OrderRefusal('delivery_date_closed', [
        const RefusalCause(field: 'delivery_date', code: 'closed'),
        RefusalCause(field: 'price_list_id', productId: cola, code: 'no_price'),
      ]),
    );
    await settle(tester);

    expect(find.byKey(const Key('order.rejected_banner')), findsOneWidget);
    expect(find.text('The server rejected the order'), findsOneWidget);
    expect(
      find.text(
        'Delivery date 14 Nov is a closed day for the outlet. Pick another '
        'date in the details and send again.',
      ),
      findsOneWidget,
    );
    expect(
      find.text('Delivery date: The outlet is closed on this day'),
      findsOneWidget,
    );
    expect(find.text('No price on the server'), findsOneWidget);
    expect(find.text('Send again'), findsOneWidget);
    // The content stays as it was and can be changed.
    expect(find.byKey(const Key('order.menu')), findsOneWidget);

    await tapKey(tester, 'order.send');
    await settle(tester);
    final again = (await io(tester, draftA))!;
    expect(again.status, OrderDraftStatus.queued);
    expect(again.id, isNot('draft-$outletA'));
  });

  testScreens('the other refusals say what the spec says', (tester) async {
    await seedDraft();
    await showDraft(tester);
    for (final (code, text) in [
      ('delivery_date_not_future', 'Delivery date must be in the future'),
      (
        'contract_inactive',
        'The selected contract is no longer available. Select another contract.',
      ),
      (
        'no_price',
        'Some products have no price on the server. Remove them or change '
            'their price type and send again.',
      ),
      (
        'validation',
        'The server rejected the order. Check the order data and try again.',
      ),
      ('conflict', 'Failed to send the order. Please try again.'),
    ]) {
      await reject(
        tester,
        OrderRefusal(code, [
          const RefusalCause(field: 'contract_id', code: 'inactive'),
          RefusalCause(
            field: 'quantity',
            productId: aqua,
            code: 'not_positive',
          ),
        ]),
      );
      await settle(tester);
      expect(find.text(text), findsOneWidget, reason: code);
    }
    expect(
      find.text(
        'Contract: The selected contract is no longer available. '
        'Select another contract.',
      ),
      findsOneWidget,
    );
    expect(find.text('Rejected by the server: check the line'), findsOneWidget);
  });

  testScreens('a draft taken back after a failed attempt says it may already '
      'be received (spec §12.1)', (tester) async {
    await seedDraft();
    await io(
      tester,
      () => orders.updateDraft(
        userId,
        outletA,
        const OrderDraftsCompanion(sendAttempted: Value(true)),
      ),
    );
    await showDraft(tester);

    expect(
      find.text(
        'This order may already have been received. Changes made now '
        'may be ignored.',
      ),
      findsOneWidget,
    );
  });

  testScreens('«Delete draft» asks first and closes the draft (spec §6.4)', (
    tester,
  ) async {
    await seedDraft();
    await showDraft(tester);
    await tapKey(tester, 'order.menu');
    await tapKey(tester, 'order.delete');
    expect(
      find.text('Do you really want to delete the order draft?'),
      findsOneWidget,
    );
    await tapKey(tester, 'order.delete_cancel');
    expect(await io(tester, draftA), isNotNull);

    await tapKey(tester, 'order.menu');
    await tapKey(tester, 'order.delete');
    await tapKey(tester, 'order.delete_confirm');
    await settle(tester);

    expect(await io(tester, draftA), isNull);
    expect(find.byKey(const Key('order.draft')), findsNothing);
    expect(find.text('Order draft deleted'), findsOneWidget);
  });

  testScreens('the tab: statuses with their notes; «⋮» deletes a draft but '
      'not a queued order; «Delete all drafts» keeps the queued one (spec '
      '§20 No. 30)', (tester) async {
    await seedDraft();
    await seedDraft(outlet: outletB);
    await orders.updateDraft(
      userId,
      outletB,
      const OrderDraftsCompanion(status: Value(OrderDraftStatus.queued)),
    );
    await showHome(tester);
    await tapKey(tester, 'tab.orders');

    expect(find.text('Drafts · 2'), findsOneWidget);
    expect(find.text('Draft'), findsOneWidget);
    expect(find.text('Queued'), findsOneWidget);
    expect(find.text('Sends by itself when online'), findsOneWidget);
    await tapKey(tester, 'orders.draft_menu.$outletB');
    expect(find.byKey(Key('orders.delete.$outletB')), findsNothing);
    expect(find.byKey(Key('orders.open.$outletB')), findsOneWidget);
    await tester.tapAt(Offset.zero);
    await tester.pumpAndSettle();

    await reject(tester, const OrderRefusal('validation'));
    await settle(tester);
    expect(find.text('Rejected'), findsOneWidget);
    expect(find.byKey(Key('orders.note.$outletA')), findsOneWidget);

    await tapKey(tester, 'orders.menu');
    await tapKey(tester, 'orders.delete_all');
    expect(
      find.text('Do you really want to delete all order drafts?'),
      findsOneWidget,
    );
    await tapKey(tester, 'order.delete_confirm');
    await settle(tester);

    expect(find.text('Drafts · 1'), findsOneWidget);
    expect(await io(tester, draftA), isNull);
    expect(await io(tester, () => orders.draft(userId, outletB)), isNotNull);
  });

  testScreens('the card «⋮» deletes a draft after the confirmation', (
    tester,
  ) async {
    await seedDraft();
    await showHome(tester);
    await tapKey(tester, 'tab.orders');
    await tapKey(tester, 'orders.draft_menu.$outletA');
    await tapKey(tester, 'orders.delete.$outletA');
    await tapKey(tester, 'order.delete_confirm');
    await settle(tester);

    expect(find.text('Order draft deleted'), findsOneWidget);
    expect(find.text('No drafts created'), findsOneWidget);
  });

  testScreens(
    '«Send» on the phone triggers the upload at once (ADR-0139 p. 2)',
    (tester) async {
      await seedDraft();
      await showHome(tester);
      await tapKey(tester, 'tab.orders');
      await tapKey(tester, 'orders.draft.$outletA');
      await tapKey(tester, 'order.send');
      await settle(tester);
      expect(upTriggers, 1);
    },
  );

  group('«Sent»', () {
    Future<void> putSent(
      String id, {
      required String acceptedAt,
      int number = 17,
      List<Map<String, Object?>> finalLines = const [],
      String outlet = outletA,
    }) => db
        .into(db.orders)
        .insert(
          OrdersCompanion.insert(
            id: id,
            number: number,
            outletId: outlet,
            acceptedAt: DateTime.parse(acceptedAt),
            record: jsonEncode({
              ...orderJson(
                id,
                outletId: outlet,
                number: number,
                total: '120.0000',
                acceptedAt: acceptedAt,
              ),
              'discount_percent': '5.0',
              'delivery_method': 'shipment',
              'final_lines': finalLines,
            }),
          ),
        );

    testScreens('the list by day, the latest first, opens offline; the order: '
        'details, final lines, totals (spec §20 No. 22, 31)', (tester) async {
      await putSent('o-old', acceptedAt: '2026-11-01T09:00:00Z', number: 3);
      await putSent(
        'o-yesterday',
        acceptedAt: '2026-11-10T09:00:00Z',
        number: 9,
      );
      await putSent(
        'o-today',
        acceptedAt: '2026-11-11T08:00:00Z',
        number: 1042,
        outlet: outletB,
        finalLines: [
          {
            'product_id': aqua.toUpperCase(),
            'quantity': 48,
            'discount_percent': null,
            'unit_price': '2.3700',
            'line_sum': '113.7600',
            'vat': '21.2700',
            'weight_kg': '24.000',
          },
          {
            'product_id': 'gone-sku',
            'quantity': 2,
            'discount_percent': '5',
            'unit_price': '3.0000',
            'line_sum': '6.0000',
            'vat': '1.1200',
            'weight_kg': '0.400',
          },
        ],
      );
      await showHome(tester);
      await tapKey(tester, 'tab.orders');
      await tapKey(tester, 'orders.segment.sent');

      expect(find.textContaining('Today, '), findsOneWidget);
      expect(find.textContaining('Yesterday, '), findsOneWidget);
      final numbers = [
        for (final w in tester.widgetList<Text>(
          find.byWidgetPredicate(
            (w) =>
                w is Text &&
                (w.key?.toString().contains('orders.sent_number') ?? false),
          ),
        ))
          w.data,
      ];
      expect(numbers, ['No. 1042', 'No. 9', 'No. 3']);
      expect(find.text('120.00 PLN'), findsNWidgets(3));
      expect(find.text('Delivery 13 Nov · 1 item'), findsNWidgets(3));

      await tapKey(tester, 'orders.sent.o-today');

      expect(find.text('Order No. 1042'), findsOneWidget);
      expect(find.byKey(const Key('sent.created')), findsOneWidget);
      expect(find.textContaining('Field Worker'), findsOneWidget);
      expect(find.textContaining('Contract 1'), findsOneWidget);
      expect(find.textContaining('Corner Shop LLC'), findsOneWidget);
      expect(find.textContaining('Main'), findsOneWidget);
      expect(find.textContaining('Shipment'), findsOneWidget);
      expect(find.textContaining('5%'), findsWidgets);
      // The final lines win; the price is with the discount, not applied again.
      expect(find.text('Aqua 0.5'), findsOneWidget);
      expect(find.text('Product is no longer in the catalog'), findsOneWidget);
      expect(find.text('48 × 2.37 PLN'), findsOneWidget);
      expect(find.text('113.76 PLN'), findsOneWidget);
      expect(
        tester.widget<Text>(find.byKey(const Key('sent.totals.pieces'))).data,
        '50',
      );
      expect(
        tester.widget<Text>(find.byKey(const Key('sent.totals.sum'))).data,
        '119.76 PLN',
      );
      expect(
        tester.widget<Text>(find.byKey(const Key('sent.totals.weight'))).data,
        '24.4 kg',
      );
      expect(
        tester.widget<Text>(find.byKey(const Key('sent.totals.vat'))).data,
        '22.39 PLN',
      );
    });

    testScreens('no sent orders say so; in Russian the texts are Russian', (
      tester,
    ) async {
      await showHome(tester, locale: const Locale('ru'));
      await tapKey(tester, 'tab.orders');
      await tapKey(tester, 'orders.segment.sent');
      expect(find.text('Нет созданных заказов'), findsOneWidget);
    });

    testScreens('an order gone from the phone says so', (tester) async {
      await putSent('o-1', acceptedAt: '2026-11-11T08:00:00Z');
      await showHome(tester);
      await tapKey(tester, 'tab.orders');
      await tapKey(tester, 'orders.segment.sent');
      await io(tester, () => db.delete(db.orders).go());
      await tester.tap(
        find.byKey(const Key('orders.sent.o-1')),
        warnIfMissed: false,
      );
      await settle(tester);
      expect(find.byKey(const Key('sent.gone')), findsOneWidget);
    });
  });

  testScreens('«Upload» lists queued orders with the visits (RFC-4)', (
    tester,
  ) async {
    await seedDraft();
    await orders.updateDraft(
      userId,
      outletA,
      const OrderDraftsCompanion(status: Value(OrderDraftStatus.queued)),
    );
    await pump(
      tester,
      UploadScreen(
        session: session,
        work: work,
        sync: SyncControls(
          watchStatus: () => Stream.value(const SyncStatus(pendingOrders: 1)),
          syncNow: () async {},
          visitCompleted: () async {},
        ),
      ),
    );

    expect(find.byKey(Key('upload.order.$outletA')), findsOneWidget);
    expect(find.text('Order · Corner Shop'), findsOneWidget);
  });
}
