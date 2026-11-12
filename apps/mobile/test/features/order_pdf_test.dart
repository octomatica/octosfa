import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pdf/pdf.dart' show PdfPageFormat;
import 'package:printing/printing.dart' show PdfPreview;
import 'package:sfa/api/generated/models/sync_order.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/data/orders.dart';
import 'package:sfa/device/pdf_view.dart';
import 'package:sfa/device/share.dart' show replaceSharedFile;
import 'package:sfa/features/orders/order_document.dart';
import 'package:sfa/features/orders/order_entry.dart';
import 'package:sfa/features/orders/order_pdf.dart';
import 'package:sfa/features/orders/order_pdf_screen.dart';
import 'package:sfa/features/orders/order_snapshot.dart';
import 'package:sfa/features/orders/sent_order_screen.dart';
import 'package:sfa/l10n/language.dart';
import 'package:sfa/ui/tokens/tokens.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';
import '../helpers/orders.dart';
import '../helpers/pdf_text.dart';

/// Task O.15 (spec §14, RFC-4 «PDF», ADR-0141): the PDF of a draft and of a sent order, built on
/// the phone without the network in the language of the interface, viewed and shared; scenario
/// O-14, spec §20 No. 22–24.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FieldWork work;
  late OrderData orders;
  late FakeFileShare share;
  final now = DateTime.utc(2026, 11, 11, 9);
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );
  final aqua = sku(1);
  final cola = sku(2);
  final gone = sku(3);

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_order_pdf_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'c5' * 32);
    share = FakeFileShare();
    work = fieldWork(db, dir, clock: () => now, orders: true, fileShare: share);
    orders = work.orders!;
    await seedField(db);
    await seedOrders(
      db,
      orders: orderSettingsJson(
        discountEdit: true,
        deliveryTypeEnabled: true,
        promoEnabled: true,
      ),
      outlets: {
        outletA: outletOrderDataJson(
          outletA,
          promos: [
            {
              'id': 'p1000000-0000-4000-8000-000000000001',
              'name': 'Autumn −10%',
              'starts_on': '2026-11-01',
              'ends_on': '2026-11-30',
            },
          ],
        ),
        outletB: outletOrderDataJson(outletB),
      },
    );
    await putProduct(db, aqua, 'Aqua 0.5', weightKg: '0.53');
    await putProduct(db, cola, 'Cola 1 l', weightKg: '1.05');
    await putProduct(db, gone, 'Gone tea');
    await putPrice(db, aqua, listBase, '2.49');
    await putPrice(db, cola, listBase, '3.00');
    await putStock(db, aqua, 240);
    await putStock(db, cola, 30);
  });

  tearDown(() async {
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<T> io<T>(WidgetTester tester, Future<T> Function() run) async =>
      (await tester.runAsync(run)) as T;

  /// The draft of [outletA]: 48 × Aqua at −5%, 2 × Cola, Gone tea without a price (R-DATA-7),
  /// a 10% order discount, shipment.
  Future<void> seedDraft() async {
    await putDraft(db, outletId: outletA, discount: '10');
    await (db.update(db.orderDrafts)..where((d) => d.outletId.equals(outletA)))
        .write(const OrderDraftsCompanion(deliveryMethod: Value('shipment')));
    await putLine(
      db,
      outletId: outletA,
      product: aqua,
      quantity: 48,
      discount: '5',
    );
    await putLine(
      db,
      outletId: outletA,
      product: cola,
      quantity: 2,
      position: 1,
    );
    await putLine(
      db,
      outletId: outletA,
      product: gone,
      quantity: 1,
      position: 2,
    );
  }

  /// A sent order of [outletB] as the stream `orders` leaves it.
  Future<void> putSent(
    String id, {
    int number = 1042,
    List<Map<String, Object?>> lines = const [],
    List<Map<String, Object?>> finalLines = const [],
  }) => db
      .into(db.orders)
      .insert(
        OrdersCompanion.insert(
          id: id,
          number: number,
          outletId: outletB,
          acceptedAt: DateTime.utc(2026, 11, 11, 8),
          record: jsonEncode({
            ...orderJson(id, outletId: outletB, number: number),
            'delivery_method': 'pickup',
            'discount_percent': '5.0',
            'lines': ?lines.isEmpty ? null : lines,
            'final_lines': finalLines,
          }),
        ),
      );

  Map<String, Object?> preLine(
    String product, {
    required int quantity,
    required String price,
    required String sum,
    String? discount,
  }) => {
    'product_id': product.toUpperCase(),
    'quantity': quantity,
    'price_list_id': listBase,
    'discount_percent': discount,
    'unit_price': '90.0000',
    'discounted_unit_price': price,
    'line_sum': sum,
    'vat_rate': '23',
    'vat': '47.9600',
    'weight_kg': '1.500',
  };

  Future<void> pump(WidgetTester tester, Widget home, {Locale? locale}) async {
    tester.view.physicalSize = const Size(1200, 2800);
    tester.view.devicePixelRatio = 1.5;
    addTearDown(tester.view.reset);
    // The decimal separator follows the language of the phone (ADR-0094 p. 9).
    if (locale != null) {
      tester.platformDispatcher.localeTestValue = locale;
      addTearDown(tester.platformDispatcher.clearLocaleTestValue);
    }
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

  /// [build] with a context of [locale].
  Future<OrderDocument> documentIn(
    WidgetTester tester,
    Locale locale,
    OrderDocument Function(BuildContext context) build,
  ) async {
    late OrderDocument document;
    await pump(
      tester,
      Builder(
        builder: (context) {
          document = build(context);
          return const SizedBox();
        },
      ),
      locale: locale,
    );
    return document;
  }

  Future<OrderDocument> draftIn(WidgetTester tester, Locale locale) async {
    final snapshot = await io(
      tester,
      () => OrderSnapshot.load(
        orders,
        work.data.outlet,
        userId: userId,
        projectId: projectId,
        outletId: outletA,
        now: now,
      ),
    );
    return documentIn(
      tester,
      locale,
      (context) => draftDocument(
        context,
        snapshot,
        responsible: 'Field Worker',
        now: now,
      ),
    );
  }

  Future<OrderDocument> sentIn(
    WidgetTester tester,
    Locale locale,
    String id,
  ) async {
    final sent = (await io(tester, () => orders.sentOrder(id)))!;
    final names = await io(
      tester,
      () => orders.names(
        products: [for (final l in SentLine.of(sent.order)) l.productId],
      ),
    );
    final data = await io(tester, () => orders.outletData(outletB));
    final settings = await io(tester, orders.settings);
    return documentIn(
      tester,
      locale,
      (context) => sentDocument(
        context,
        sent,
        names: names,
        data: data,
        settings: settings,
        responsible: 'Field Worker',
        now: now,
      ),
    );
  }

  /// The text of [document] as a reader of the PDF copies it.
  Future<String> pdfOf(WidgetTester tester, OrderDocument document) async {
    final pdf = await io(tester, () async {
      final fonts = await OrderPdfFonts.load();
      return renderOrderPdf(document, fonts, compress: false);
    });
    expect(latin1.decode(pdf.bytes.sublist(0, 5)), '%PDF-');
    expect(pdf.pages, 1);
    return pdfText(pdf.bytes);
  }

  List<String> column(OrderDocument d, int row) => d.rows[row];

  group('the draft (spec §14 «PDF черновика»)', () {
    testScreens('header, «List price», sums after discounts, an unavailable '
        'line without price and sum, totals; the PDF has it all (O-14)', (
      tester,
    ) async {
      await seedDraft();
      final d = await draftIn(tester, const Locale('en'));

      expect(d.title, 'Order (draft)');
      expect(d.generated, 'Generated 11 Nov 2026 ${_hm(now)}');
      final head = Map.fromEntries(d.head.map((e) => MapEntry(e.$1, e.$2)));
      expect(head['Contract'], 'Contract 1');
      expect(head['Counterparty'], 'Corner Shop LLC');
      expect(head['Responsible'], 'Field Worker');
      // Spec §14: each field of its own.
      expect(head['Delivery date'], '13 Nov 2026');
      expect(head['Delivery method'], 'Shipment');
      expect(head['Warehouse'], 'Main');
      expect(head['Price type'], 'Base');
      expect(head['Promotion'], 'No');
      expect(head['Order discount'], '10%');
      expect(head['Outlet code'], 'EXT-3333');
      expect(head['Outlet'], 'Corner Shop');
      expect([for (final (k, _) in d.head) k].take(3), [
        'Outlet code',
        'Outlet',
        'Address',
      ]);
      expect(head.containsKey('Created'), isFalse);
      expect(
        [for (final c in d.columns) c.label],
        [
          'No.',
          'Product',
          'Pcs',
          'List price',
          'Disc.',
          'VAT 23%',
          'Amount',
          'Kg',
        ],
      );
      // 2.49 −10% −5% = 2.13 (spec §11.2) × 48 = 102.24; VAT 102.24 × 23 / 123 = 19.12.
      expect(column(d, 0), [
        '1',
        'Aqua 0.5',
        '48',
        '2.49',
        '5%',
        '19.12',
        '102.24',
        '25.44',
      ]);
      // 3.00 −10% = 2.70 × 2.
      expect(column(d, 1), [
        '2',
        'Cola 1 l',
        '2',
        '3.00',
        '',
        '1.01',
        '5.40',
        '2.1',
      ]);
      expect(column(d, 2), [
        '3',
        'Gone tea',
        '1',
        '',
        '',
        '',
        'Unavailable',
        '',
      ]);
      expect(d.totals, ['', 'Total', '50', '', '', '20.13', '107.64', '27.54']);
      expect(d.note, contains('Currency: EUR'));
      expect(d.fileName, 'Order_Corner_Shop_13-11.pdf');

      final text = await pdfOf(tester, d);
      for (final t in [
        'Order (draft)',
        'Responsible: Field Worker',
        'Counterparty: Corner Shop LLC',
        'List price',
        'Aqua 0.5',
        '102.24',
        'Unavailable',
        '107.64',
        'Currency: EUR.',
      ]) {
        expect(text, contains(t));
      }
    });

    testScreens('in Russian every label and value is Russian, with the '
        'decimal comma; Cyrillic survives the PDF (O-14)', (tester) async {
      await seedDraft();
      final d = await draftIn(tester, const Locale('ru'));

      expect(d.title, 'Заказ (черновик)');
      final head = Map.fromEntries(d.head.map((e) => MapEntry(e.$1, e.$2)));
      expect(head['Ответственный'], 'Field Worker');
      expect(head['Код точки'], 'EXT-3333');
      expect(head['Точка'], 'Corner Shop');
      expect(head['Дата доставки'], '13.11.2026');
      expect(head['Способ доставки'], 'Отгрузка');
      expect(head['Акция'], 'Нет');
      expect(head['Скидка на заказ'], '10 %');
      expect(d.columns[3].label, 'Цена по прайсу');
      expect(column(d, 0)[3], '2,49');
      expect(column(d, 0)[6], '102,24');
      expect(column(d, 2)[6], 'Недоступно');
      expect(d.fileName, 'Заказ_Corner_Shop_13-11.pdf');

      final text = await pdfOf(tester, d);
      for (final t in [
        'Заказ (черновик)',
        'Ответственный: Field Worker',
        'Цена по прайсу',
        '102,24',
        'Итого',
        'Валюта: EUR.',
      ]) {
        expect(text, contains(t));
      }
    });

    testScreens('without discount_edit no discount column or order '
        'discount; without delivery types no method; a promotion by name', (
      tester,
    ) async {
      await setOrderSettings(db, orderSettingsJson(promoEnabled: true));
      await seedDraft();
      await (db.update(
        db.orderDrafts,
      )..where((d) => d.outletId.equals(outletA))).write(
        const OrderDraftsCompanion(
          promoId: Value('p1000000-0000-4000-8000-000000000001'),
        ),
      );
      final d = await draftIn(tester, const Locale('en'));
      final head = Map.fromEntries(d.head.map((e) => MapEntry(e.$1, e.$2)));
      expect(head['Delivery date'], '13 Nov 2026');
      expect(head.containsKey('Delivery method'), isFalse);
      expect(head['Promotion'], 'Autumn −10%');
      expect(head.containsKey('Order discount'), isFalse);
      expect([for (final c in d.columns) c.label], isNot(contains('Disc.')));
      expect(column(d, 0), [
        '1',
        'Aqua 0.5',
        '48',
        '2.49',
        '22.35',
        '119.52',
        '25.44',
      ]);
    });
  });

  testScreens('promotions off in the project: no «Promotion» in the PDF of a '
      'draft or of a sent order, even with one chosen (ADR-0141 p. 9 c)', (
    tester,
  ) async {
    await setOrderSettings(
      db,
      orderSettingsJson(discountEdit: true, deliveryTypeEnabled: true),
    );
    await seedDraft();
    await (db.update(
      db.orderDrafts,
    )..where((d) => d.outletId.equals(outletA))).write(
      const OrderDraftsCompanion(
        promoId: Value('p1000000-0000-4000-8000-000000000001'),
        promoParticipation: Value(true),
      ),
    );
    await putSent(
      'o-promo',
      lines: [preLine(aqua, quantity: 3, price: '85.5000', sum: '256.5000')],
    );
    for (final d in [
      await draftIn(tester, const Locale('en')),
      await sentIn(tester, const Locale('en'), 'o-promo'),
    ]) {
      expect([for (final (k, _) in d.head) k], isNot(contains('Promotion')));
      final text = await pdfOf(tester, d);
      expect(text, isNot(contains('Promotion')));
      expect(text, isNot(contains('Autumn')));
    }
    final ru = await draftIn(tester, const Locale('ru'));
    expect([for (final (k, _) in ru.head) k], isNot(contains('Акция')));
  });

  group('the sent order (spec §14 «PDF отправленного заказа»)', () {
    testScreens('the final lines when there are any (spec §20 No. 22); '
        '«Discounted price», number and creation', (tester) async {
      await putSent(
        'o-final',
        lines: [preLine(aqua, quantity: 50, price: '2.4900', sum: '124.5000')],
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
        ],
      );
      final d = await sentIn(tester, const Locale('en'), 'o-final');

      expect(d.title, 'Order No. 1042');
      final head = Map.fromEntries(d.head.map((e) => MapEntry(e.$1, e.$2)));
      expect(
        head['Created'],
        '11 Nov 2026 ${_hm(DateTime.utc(2026, 11, 11, 9))}',
      );
      expect(head['Delivery date'], '13 Nov 2026');
      expect(head['Delivery method'], 'Pickup');
      expect(head['Order discount'], '5%');
      expect(head['Promotion'], 'No');
      expect(d.columns[3].label, 'Discounted price');
      expect(d.rows, [
        ['1', 'Aqua 0.5', '48', '2.37', '', '21.27', '113.76', '24'],
      ]);
      expect(d.fileName, 'Order_1042.pdf');

      final text = await pdfOf(tester, d);
      expect(text, contains('Order No. 1042'));
      expect(text, contains('Discounted price'));
      expect(text, contains('113.76'));
      expect(text, isNot(contains('124.50')));
    });

    testScreens('empty final lines: the pre-order lines; the server price '
        '85.50 with 5% gives 85.50 × quantity, the discount is not applied '
        'again (spec §20 No. 22, 23); in Russian «Цена со скидкой»', (
      tester,
    ) async {
      await putSent(
        'o-pre',
        lines: [
          preLine(
            aqua,
            quantity: 3,
            price: '85.5000',
            sum: '256.5000',
            discount: '5',
          ),
        ],
      );
      final d = await sentIn(tester, const Locale('ru'), 'o-pre');

      expect(d.columns[3].label, 'Цена со скидкой');
      expect(d.rows.single, [
        '1',
        'Aqua 0.5',
        '3',
        '85,50',
        '5 %',
        '47,96',
        '256,50',
        '1,5',
      ]);
      expect(d.totals[6], '256,50');
      final text = await pdfOf(tester, d);
      expect(text, contains('Цена со скидкой'));
      expect(text, contains('256,50'));
      // 85.50 × 0.95 × 3 would be 243.68.
      expect(text, isNot(contains('243,6')));
      expect(text, contains('Заказ № 1042'));
    });
  });

  group('screens (RFC-4 «PDF»)', () {
    Future<void> showDraft(WidgetTester tester, {Locale? locale}) async {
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
        locale: locale,
      );
      await tester.tap(find.byKey(const Key('open')));
      await tester.pumpAndSettle();
    }

    /// Lets the PDF render and the screen show it.
    Future<void> rendered(WidgetTester tester) async {
      for (var i = 0; i < 20; i++) {
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 50)),
        );
        await tester.pump();
        if (find.byKey(const Key('pdf.view')).evaluate().isNotEmpty ||
            find.byKey(const Key('order.pdf_failed')).evaluate().isNotEmpty) {
          break;
        }
      }
      await tester.pumpAndSettle();
    }

    testScreens('«PDF» of a draft without details says «Order details are '
        'not filled in» (spec §20 No. 5)', (tester) async {
      await putDraft(db, outletId: outletA);
      await (db.update(db.orderDrafts)
            ..where((d) => d.outletId.equals(outletA)))
          .write(const OrderDraftsCompanion(deliveryDate: Value(null)));
      await putLine(db, outletId: outletA, product: aqua, quantity: 2);
      await showDraft(tester);
      // A new or incomplete draft opens on its details (ADR-0138 p. 8).
      if (find.byKey(const Key('order.pdf')).evaluate().isEmpty) {
        await tester.pageBack();
        await tester.pumpAndSettle();
      }
      await tester.tap(find.byKey(const Key('order.pdf')));
      await tester.pumpAndSettle();
      expect(find.text('Order details are not filled in'), findsOneWidget);
      expect(find.byType(OrderPdfScreen), findsNothing);
    });

    testScreens('«PDF» of a ready draft opens the document offline: the file '
        'name, its pages; «Share» hands the PDF to the share sheet', (
      tester,
    ) async {
      await seedDraft();
      await showDraft(tester);
      await tester.tap(find.byKey(const Key('order.pdf')));
      await tester.pump();
      await rendered(tester);

      expect(find.byType(OrderPdfScreen), findsOneWidget);
      expect(find.text('Order_Corner_Shop_13-11.pdf'), findsOneWidget);
      expect(find.text('1 page · built on the phone'), findsOneWidget);
      expect(find.byKey(const Key('pdf.view')), findsOneWidget);

      await tester.tap(find.byKey(const Key('order.pdf_share')));
      await tester.pumpAndSettle();
      expect(share.shared, hasLength(1));
      final shared = share.shared.single;
      expect(shared.name, 'Order_Corner_Shop_13-11.pdf');
      expect(shared.mimeType, 'application/pdf');
      expect(latin1.decode(shared.bytes.sublist(0, 5)), '%PDF-');

      // The share icon of the bar does the same.
      await tester.tap(find.byTooltip('Share'));
      await tester.pumpAndSettle();
      expect(share.shared, hasLength(2));
    });

    testScreens('a queued order still has its PDF (RFC-7 «Состояния»)', (
      tester,
    ) async {
      await seedDraft();
      await (db.update(
        db.orderDrafts,
      )..where((d) => d.outletId.equals(outletA))).write(
        const OrderDraftsCompanion(status: Value(OrderDraftStatus.queued)),
      );
      await showDraft(tester, locale: const Locale('ru'));
      await tester.tap(find.byKey(const Key('order.pdf')));
      await tester.pump();
      await rendered(tester);
      expect(find.text('Заказ_Corner_Shop_13-11.pdf'), findsOneWidget);
      expect(find.text('1 страница · собран на телефоне'), findsOneWidget);
      expect(
        find.text('Поделиться: печать, почта, мессенджер'),
        findsOneWidget,
      );
    });

    testScreens('«Order PDF» of a sent order opens and shares it', (
      tester,
    ) async {
      await putSent(
        'o-1',
        lines: [preLine(aqua, quantity: 3, price: '85.5000', sum: '256.5000')],
      );
      await pump(
        tester,
        SentOrderScreen(session: session, work: work, orderId: 'o-1'),
      );
      await tester.tap(find.byKey(const Key('sent.pdf')));
      await tester.pump();
      await rendered(tester);
      expect(find.text('Order_1042.pdf'), findsOneWidget);
      await tester.tap(find.byKey(const Key('order.pdf_share')));
      await tester.pumpAndSettle();
      expect(share.shared.single.name, 'Order_1042.pdf');
    });

    testScreens('a document that fails to build says «Failed to generate the '
        'document» instead of a spinner (spec K23); no «Share»', (
      tester,
    ) async {
      await pump(
        tester,
        OrderPdfScreen(
          share: share,
          view: const FakePdfView(),
          responsible: () async => 'Field Worker',
          document: (_, _) => throw StateError('no data'),
        ),
      );
      expect(find.text('Failed to generate the document'), findsOneWidget);
      expect(find.byKey(const Key('order.pdf_share')), findsNothing);

      await pump(
        tester,
        OrderPdfScreen(
          share: share,
          view: const FakePdfView(),
          responsible: () async => 'Field Worker',
          document: (_, _) => const OrderDocument(
            title: 't',
            generated: 'g',
            head: [],
            columns: [],
            rows: [],
            totals: [],
            note: 'n',
            fileName: 'f.pdf',
          ),
          render: (_) => Future.error(const FileSystemException('font')),
        ),
        locale: const Locale('ru'),
      );
      expect(find.text('Не удалось сформировать документ'), findsOneWidget);
      expect(share.shared, isEmpty);
    });

    testScreens('a rejected order has its PDF too (RFC-7 «Состояния»: '
        '«Отклонён» — всё)', (tester) async {
      await seedDraft();
      await (db.update(
        db.orderDrafts,
      )..where((d) => d.outletId.equals(outletA))).write(
        OrderDraftsCompanion(
          status: const Value(OrderDraftStatus.rejected),
          rejection: Value(jsonEncode({'code': 'no_price', 'causes': []})),
        ),
      );
      await showDraft(tester);
      expect(find.byKey(const Key('order.rejected_banner')), findsOneWidget);
      await tester.tap(find.byKey(const Key('order.pdf')));
      await tester.pump();
      await rendered(tester);
      expect(find.byKey(const Key('pdf.view')), findsOneWidget);
      await tester.tap(find.byKey(const Key('order.pdf_share')));
      await tester.pumpAndSettle();
      expect(share.shared.single.name, 'Order_Corner_Shop_13-11.pdf');
    });

    testScreens('the name of «Responsible» that cannot be read says «Failed '
        'to generate the document» (spec K23), for a draft and a sent order', (
      tester,
    ) async {
      await seedDraft();
      await putSent(
        'o-1',
        lines: [preLine(aqua, quantity: 3, price: '85.5000', sum: '256.5000')],
      );
      work = FieldWork(
        data: work.data,
        visits: work.visits,
        location: work.location,
        camera: work.camera,
        photosDirectory: work.photosDirectory,
        orders: _BrokenOrders(db, FieldData(db), sent: true),
        pdfView: const FakePdfView(),
        fileShare: share,
        clock: () => now,
      );
      await showDraft(tester);
      await tester.tap(find.byKey(const Key('order.pdf')));
      await tester.pump();
      await rendered(tester);
      expect(find.text('Failed to generate the document'), findsOneWidget);
      expect(find.byKey(const Key('order.pdf_share')), findsNothing);

      // A fresh app: the routes of the draft go.
      await unmount(tester);
      await pump(
        tester,
        SentOrderScreen(session: session, work: work, orderId: 'o-1'),
      );
      await tester.tap(find.byKey(const Key('sent.pdf')));
      await tester.pump();
      await rendered(tester);
      expect(find.text('Failed to generate the document'), findsOneWidget);
      expect(share.shared, isEmpty);
    });

    testScreens('details of a sent order that fail to load say so instead of '
        'a spinner (spec §20 No. 24)', (tester) async {
      final broken = FieldWork(
        data: work.data,
        visits: work.visits,
        location: work.location,
        camera: work.camera,
        photosDirectory: work.photosDirectory,
        orders: _BrokenOrders(db, FieldData(db)),
        pdfView: const FakePdfView(),
        fileShare: share,
      );
      await pump(
        tester,
        SentOrderScreen(session: session, work: broken, orderId: 'o-1'),
      );
      expect(
        find.text(
          'Failed to load order details. Check your network connection.',
        ),
        findsOneWidget,
      );
      expect(find.byType(CircularProgressIndicator), findsNothing);
      expect(find.byKey(const Key('sent.pdf')), findsNothing);
    });
  });

  test('the app shows the PDF with printing, its own print and share '
      'actions off: «Share» is the screen\'s', () {
    final preview = const PrintingPdfView().view(
      Uint8List.fromList([1, 2, 3]),
      background: const Color(0xFF808080),
      loading: const SizedBox(),
      error: (_) => const SizedBox(),
    );
    expect(preview, isA<PdfPreview>());
    final p = preview as PdfPreview;
    expect(p.useActions, isFalse);
    expect(p.allowPrinting, isFalse);
    expect(p.allowSharing, isFalse);
    expect(p.build(PdfPageFormat.a4), [1, 2, 3]);
  });

  test(
    'a shared file replaces the one an earlier share left: one document '
    'with personal data at most stays in the cache (ADR-0141 p. 8)',
    () async {
      final root = Directory.systemTemp.createTempSync('sfa_shared_test');
      addTearDown(() => root.deleteSync(recursive: true));
      final folder = Directory('${root.path}/shared');
      await replaceSharedFile(folder, Uint8List.fromList([1]), 'Order_1.pdf');
      final second = await replaceSharedFile(
        folder,
        Uint8List.fromList([2, 3]),
        'Order_2.pdf',
      );
      expect(folder.listSync().map((f) => f.path), [second.path]);
      expect(second.readAsBytesSync(), [2, 3]);
    },
  );

  test('SyncOrder fixtures parse (the helper of these tests)', () {
    expect(SyncOrder.fromJson(orderJson('x', outletId: outletB)).number, 17);
  });
}

/// «HH:mm» of [at] on the clock of the test machine.
String _hm(DateTime at) {
  final local = at.toLocal();
  String two(int n) => '$n'.padLeft(2, '0');
  return '${two(local.hour)}:${two(local.minute)}';
}

/// Orders whose sent order cannot be read (a damaged database).
class _BrokenOrders extends OrderData {
  _BrokenOrders(super.db, super.field, {this.sent = false});

  /// The sent order reads; only the user's name fails.
  final bool sent;

  @override
  Future<SentOrder?> sentOrder(String id) => sent
      ? super.sentOrder(id)
      : Future.error(const FileSystemException('damaged'));

  @override
  Future<String?> userName(String userId) =>
      Future.error(const FileSystemException('damaged'));
}
