import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/features/orders/order_details_bloc.dart';
import 'package:sfa/features/orders/order_details_screen.dart';
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/features/orders/order_entry.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/orders.dart';

/// Task O.12: the «Orders» tab, «Create order» in the outlet card and in a visit, «Details» (RFC-4
/// «Заказы»; scenarios O-1, O-7; spec §20 No. 4, 5, 28).
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late StreamController<SyncStatus> status;
  var now = DateTime.utc(2026, 11, 11, 9);
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );

  setUp(() async {
    now = DateTime.utc(2026, 11, 11, 9);
    dir = Directory.systemTemp.createTempSync('sfa_orders_screens_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'e7' * 32);
    work = fieldWork(db, dir, clock: () => now, orders: true);
    status = StreamController<SyncStatus>.broadcast();
    await seedField(db);
  });

  tearDown(() async {
    await status.close();
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester, {Widget? home}) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        home:
            home ??
            HomeScreen(
              session: session,
              work: work,
              sync: SyncControls(
                watchStatus: () => status.stream,
                syncNow: () async {},
                visitCompleted: () async {},
              ),
            ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(Key(key)));
    await tester.tap(find.byKey(Key(key)));
    await tester.pumpAndSettle();
  }

  Future<void> openOutletCard(WidgetTester tester) async {
    await tapKey(tester, 'tab.outlets');
    await tapKey(tester, 'outlet.$outletA');
  }

  final withContract = {outletA: outletOrderDataJson(outletA)};

  testScreens('O-1: a worker who may order sees «Orders» and «Create order» at '
      'an outlet with a contract; turned off, both go', (tester) async {
    await seedOrders(db, outlets: withContract);
    await show(tester);
    expect(find.byKey(const Key('tab.orders')), findsOneWidget);
    expect(find.text('Orders'), findsOneWidget);

    await openOutletCard(tester);
    expect(find.text('Create order'), findsOneWidget);
    Navigator.of(tester.element(find.text('Create order'))).pop();
    await tester.pumpAndSettle();
    // Big Market has no contract.
    await tapKey(tester, 'outlet.$outletB');
    expect(find.byKey(const Key('order.entry')), findsNothing);
    Navigator.of(tester.element(find.text('Big Market').last)).pop();
    await tester.pumpAndSettle();

    await setOrderSettings(db, orderSettingsJson(enabled: false));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('tab.orders')), findsNothing);
    await tapKey(tester, 'outlet.$outletA');
    expect(find.byKey(const Key('order.entry')), findsNothing);
  });

  testScreens('O-1: a worker without the right (orders off for them) sees no '
      '«Orders» and no «Create order»', (tester) async {
    await seedOrders(
      db,
      orders: orderSettingsJson(enabled: false),
      outlets: withContract,
    );
    await show(tester);
    expect(find.byKey(const Key('tab.orders')), findsNothing);
    await openOutletCard(tester);
    expect(find.byKey(const Key('order.entry')), findsNothing);
  });

  testScreens('«Create order» opens the draft with «Details» on top; back in '
      'the card it is «Order draft» with its items and sum, and the tab lists '
      'it', (tester) async {
    await seedOrders(db, outlets: withContract);
    await show(tester);
    await openOutletCard(tester);
    await tapKey(tester, 'order.entry');
    expect(find.text('Order details'), findsOneWidget);
    expect(find.text('Contract 1'), findsOneWidget);
    expect(find.text('Corner Shop LLC'), findsOneWidget);

    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('order.draft')), findsOneWidget);
    expect(find.text('No products in the draft.'), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.text('Order draft'), findsOneWidget);
    expect(find.text('No items · 0.00 EUR'), findsOneWidget);
    Navigator.of(tester.element(find.text('Order draft'))).pop();
    await tester.pumpAndSettle();

    await tapKey(tester, 'tab.orders');
    expect(find.text('Drafts · 1'), findsOneWidget);
    expect(find.byKey(Key('orders.draft.$outletA')), findsOneWidget);
    await tapKey(tester, 'orders.draft.$outletA');
    // Still incomplete: «Details» again on top of the draft.
    expect(find.text('Order details'), findsOneWidget);
    expect(await db.select(db.orderDrafts).get(), hasLength(1));
  });

  testScreens('the tab without drafts says so', (tester) async {
    await seedOrders(db, outlets: withContract);
    await show(tester);
    await tapKey(tester, 'tab.orders');
    expect(find.text('No drafts created'), findsOneWidget);
  });

  testScreens(
    'O-7: the «Order» card of a visit opens the draft with the visit; '
    'an order accepted from the visit shows its number and sum',
    (tester) async {
      await seedOrders(db, outlets: withContract);
      await show(
        tester,
        home: Scaffold(
          body: VisitOrderCard(
            userId: userId,
            projectId: projectId,
            work: work,
            outletId: outletA,
            visitId: 'visit-1',
          ),
        ),
      );
      expect(find.text('Order'), findsOneWidget);
      await tapKey(tester, 'order.entry');
      expect(find.text('Order details'), findsOneWidget);
      expect((await db.select(db.orderDrafts).getSingle()).visitId, 'visit-1');
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.pageBack();
      await tester.pumpAndSettle();

      await db
          .into(db.orders)
          .insert(
            OrdersCompanion.insert(
              id: 'o1',
              number: 17,
              outletId: outletA,
              visitId: const Value('visit-1'),
              acceptedAt: now,
              record: jsonEncode(orderJson('o1', outletId: outletA)),
            ),
          );
      await tester.pumpAndSettle();
      expect(find.text('No. 17 · 120.00 PLN'), findsOneWidget);
    },
  );

  testScreens('No. 5: «To products» of incomplete details says «Order details '
      'are not filled in»', (tester) async {
    await seedOrders(db, outlets: withContract);
    await show(tester);
    await openOutletCard(tester);
    await tapKey(tester, 'order.entry');
    await tapKey(tester, 'order.to_products');
    expect(find.text('Order details are not filled in'), findsOneWidget);
  });

  testScreens('No. 4: the date picker offers neither today, past days nor a '
      'closed day of the outlet; a past stored date is highlighted', (
    tester,
  ) async {
    await seedOrders(
      db,
      outlets: {
        outletA: outletOrderDataJson(outletA, closedDays: ['2026-11-14']),
      },
    );
    await show(tester);
    await openOutletCard(tester);
    await tapKey(tester, 'order.entry');
    await tapKey(tester, 'order.delivery_date');

    bool enabled(String day) {
      final button = find.ancestor(
        of: find.text(day),
        matching: find.byWidgetPredicate((w) => w is InkResponse),
      );
      final ink = tester.widgetList<InkResponse>(button).toList();
      return ink.isNotEmpty && ink.first.onTap != null;
    }

    // Opens on the earliest day, 12 November.
    expect(enabled('11'), isFalse);
    expect(enabled('12'), isTrue);
    expect(enabled('14'), isFalse);
    expect(enabled('15'), isTrue);
    await tester.tap(find.text('15'));
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    expect(
      (await db.select(db.orderDrafts).getSingle()).deliveryDate,
      '2026-11-15',
    );
    expect(find.text('Delivery date must be in the future'), findsNothing);

    await db
        .update(db.orderDrafts)
        .write(const OrderDraftsCompanion(deliveryDate: Value('2026-11-10')));
    await tester.pumpAndSettle();
    expect(find.text('Delivery date must be in the future'), findsOneWidget);
  });

  testScreens('No. 28: the chosen contract removed on the server — «The '
      'selected contract is no longer available»', (tester) async {
    await seedOrders(
      db,
      outlets: {
        outletA: outletOrderDataJson(
          outletA,
          contracts: [contractJson(contractC1), contractJson(contractC2)],
          lastContract: contractC2,
        ),
      },
    );
    await show(tester);
    await openOutletCard(tester);
    await tapKey(tester, 'order.entry');
    expect(find.text('Contract 2'), findsOneWidget);

    await putOutletData(db, outletA, outletOrderDataJson(outletA));
    await tester.pumpAndSettle();
    expect(
      find.text(
        'The selected contract is no longer available. Select another '
        'contract.',
      ),
      findsOneWidget,
    );
    expect(find.text('Contract 2'), findsNothing);
  });

  testScreens('locked fields are read-only «from contract»; fields of settings '
      'that are off are not shown', (tester) async {
    await seedOrders(
      db,
      orders: orderSettingsJson(allowWarehouseEdit: false),
      outlets: withContract,
    );
    await show(tester);
    await openOutletCard(tester);
    await tapKey(tester, 'order.entry');
    expect(find.text('Base · from contract'), findsOneWidget);
    expect(find.text('Main · from contract'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.byKey(const Key('order.promo_participation')),
      200,
      scrollable: find.descendant(
        of: find.byKey(const Key('order.details')),
        matching: find.byType(Scrollable),
      ),
    );
    expect(find.byKey(const Key('order.promo_participation')), findsOneWidget);
    expect(find.byKey(const Key('order.comment')), findsOneWidget);
    expect(find.byKey(const Key('order.discount')), findsNothing);
    expect(find.byKey(const Key('order.delivery_method')), findsNothing);
  });

  testScreens('before the first sync of the order data: «Store data is not '
      'available right now»', (tester) async {
    await seedOrders(db, outlets: withContract, outletDataReady: false);
    await show(tester);
    await openOutletCard(tester);
    await tapKey(tester, 'order.entry');
    expect(find.text('Store data is not available right now'), findsOneWidget);
    // R-STORE-1: the contract cannot be picked, the comment can be typed.
    await tester.tap(find.byKey(const Key('order.contract')));
    await tester.pumpAndSettle();
    expect(find.byType(BottomSheet), findsNothing);
    await tester.scrollUntilVisible(
      find.byKey(const Key('order.comment')),
      200,
      scrollable: find.descendant(
        of: find.byKey(const Key('order.details')),
        matching: find.byType(Scrollable),
      ),
    );
    expect(
      tester.widget<TextField>(find.byKey(const Key('order.comment'))).enabled,
      isTrue,
    );
    expect(find.byKey(const Key('order.to_products')), findsOneWidget);
  });

  testScreens('spec §7: a write that fails says «Failed to save changes»', (
    tester,
  ) async {
    await seedOrders(db, outlets: withContract);
    final failing = FailingOrders(db, FieldData(db), clock: () => now)
      ..failing = true;
    await show(
      tester,
      home: BlocProvider(
        create: (_) => OrderDetailsBloc(
          orders: failing,
          outlet: work.data.outlet,
          userId: userId,
          projectId: projectId,
          outletId: outletA,
          newId: work.newId,
          clock: () => now,
        )..add(const DetailsOpened()),
        child: const OrderDetailsScreen(),
      ),
    );
    await tester.scrollUntilVisible(
      find.byKey(const Key('order.comment')),
      200,
      scrollable: find.descendant(
        of: find.byKey(const Key('order.details')),
        matching: find.byType(Scrollable),
      ),
    );
    await tester.enterText(find.byKey(const Key('order.comment')), 'hello');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('order.save_failed')), findsOneWidget);
    expect(find.text('Failed to save changes'), findsOneWidget);
    final stored = await tester.runAsync(
      () => db.select(db.orderDrafts).getSingle(),
    );
    expect(stored!.comment, isNull);
  });

  testScreens('«Orders»: a draft whose outlet is no longer on the phone is '
      'titled without its id', (tester) async {
    const gone = 'a1000000-0000-4000-8000-00000000dead';
    await seedOrders(db, outlets: withContract);
    await db
        .into(db.orderDrafts)
        .insert(
          OrderDraftsCompanion.insert(
            userId: userId,
            outletId: gone,
            id: 'draft-gone',
            projectId: projectId,
            createdAt: now,
            updatedAt: now,
          ),
        );
    await show(tester);
    await tapKey(tester, 'tab.orders');
    expect(find.text('Outlet is no longer on this phone'), findsOneWidget);
    expect(find.text(gone), findsNothing);
  });

  testScreens('Russian: the texts of the draft come from the catalogue', (
    tester,
  ) async {
    await seedOrders(db, outlets: withContract, catalogReady: false);
    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('ru'),
        localizationsDelegates: AppLocalization.delegates,
        supportedLocales: AppLocalization.locales,
        theme: SfaTheme.light(),
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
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
      ),
    );
    await tester.tap(find.byType(TextButton));
    await tester.pumpAndSettle();
    // R-DATA-2: the draft screen says so instead of its content.
    expect(find.byKey(const Key('order.catalog_unavailable')), findsOneWidget);
    expect(find.text('Данные заказов сейчас недоступны'), findsOneWidget);
    expect(find.byKey(const Key('order.add_products')), findsNothing);
  });
}
