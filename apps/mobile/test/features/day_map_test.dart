import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart';
import 'package:sfa/app/field_work.dart';
import 'package:sfa/auth/session.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/visits.dart' show GeoPoint;
import 'package:sfa/features/home/home_screen.dart';
import 'package:sfa/map/map_tiles.dart';
import 'package:sfa/ui/tokens/tokens.dart';
import 'package:sfa/l10n/language.dart';

import '../helpers/fake_api.dart' show projectId, userId;
import '../helpers/field_harness.dart';

const outletC = '55555555-5555-4555-8555-555555555555';

/// Counts the HTTP clients the app creates: the map without a tile key creates none.
class _NoNetwork extends HttpOverrides {
  int clients = 0;

  @override
  HttpClient createHttpClient(SecurityContext? context) {
    clients++;
    return super.createHttpClient(context);
  }
}

/// Widget tests of task 3.12 (S3-10, RFC-4 «Карта дня»): «List / Map» on «My day» and the day map
/// without tiles.
void main() {
  late Directory dir;
  late AppDatabase db;
  late FakeLocation location;
  late FakeMaps maps;
  late FieldWork work;
  final now = DateTime(2026, 10, 18, 11, 30);
  const session = Session(
    user: UserRow(id: userId, name: 'Field Worker', email: 'f@example.test'),
    project: ProjectRow(id: projectId, name: 'Demo Merch'),
  );
  late _NoNetwork network;
  HttpOverrides? previous;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_day_map_test');
    db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'f8' * 32);
    // The worker stands next to Kiosk, the easternmost outlet.
    location = FakeLocation(fix: const GeoPoint(52.231, 21.019, 8));
    maps = FakeMaps();
    // No tile key in the build: no tile layer (ADR-0048).
    work = fieldWork(db, dir, location: location, maps: maps, clock: () => now);
    previous = HttpOverrides.current;
    HttpOverrides.global = network = _NoNetwork();
  });

  tearDown(() async {
    HttpOverrides.global = previous;
    await db.close();
    dir.deleteSync(recursive: true);
  });

  Future<void> show(WidgetTester tester, {bool dark = false}) async {
    await tester.pumpWidget(
      MaterialApp(
        localizationsDelegates: AppLocalization.delegates,
        theme: SfaTheme.light(),
        darkTheme: SfaTheme.dark(),
        themeMode: dark ? ThemeMode.dark : ThemeMode.light,
        home: HomeScreen(session: session, work: work),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> tap(WidgetTester tester, Finder finder) async {
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  Future<void> openMap(WidgetTester tester) =>
      tap(tester, find.byKey(const Key('day.view.map')));

  Future<void> seed({
    Map<String, int?> positions = const {},
    Map<String, (double, double)?> points = const {
      outletA: (52.23, 21.00),
      outletB: (52.23, 21.01),
      outletC: (52.23, 21.02),
    },
  }) async {
    await seedField(
      db,
      outlets: const [
        (outletA, 'Corner Shop'),
        (outletB, 'Big Market'),
        (outletC, 'Kiosk'),
      ],
    );
    for (final MapEntry(key: id, value: point) in points.entries) {
      await (db.update(db.outlets)..where((o) => o.id.equals(id))).write(
        OutletsCompanion(
          latitude: Value(point?.$1),
          longitude: Value(point?.$2),
        ),
      );
    }
    for (final id in [outletA, outletB, outletC]) {
      await db
          .into(db.visitPlans)
          .insert(
            VisitPlansCompanion.insert(
              id: 'plan-$id',
              userId: const Value(userId),
              outletId: id,
              date: '2026-10-18',
              position: Value(positions[id]),
            ),
          );
    }
  }

  Future<void> visit(
    String id,
    String outlet, {
    VisitStatus status = VisitStatus.completed,
    bool cancelled = false,
  }) => db
      .into(db.visits)
      .insert(
        VisitsCompanion.insert(
          id: id,
          userId: userId,
          projectId: projectId,
          outletId: outlet,
          configVersion: 1,
          templateKey: 'slice1_visit',
          status: status,
          startedAt: now.subtract(const Duration(hours: 1)),
          finishedAt: Value(
            status == VisitStatus.draft
                ? null
                : now.subtract(const Duration(minutes: 30)),
          ),
          cancelledAt: Value(
            cancelled ? now.subtract(const Duration(minutes: 30)) : null,
          ),
          cancelReason: Value(cancelled ? 'outlet_closed' : null),
        ),
      );

  /// The number on the marker of [outlet].
  String number(WidgetTester tester, String outlet) => tester
      .widget<Text>(
        find.descendant(
          of: find.byKey(Key('day.map.marker.plan-$outlet')),
          matching: find.byType(Text),
        ),
      )
      .data!;

  IconData statusIcon(WidgetTester tester, String outlet) =>
      tester.widget<Icon>(find.byKey(Key('day.map.status.plan-$outlet'))).icon!;

  List<LatLng> route(WidgetTester tester) => tester
      .widget<PolylineLayer>(find.byKey(const Key('day.map.route')))
      .polylines
      .expand((p) => p.points)
      .toList();

  testScreens('List / Map switches «My day» between the list and the map', (
    tester,
  ) async {
    await seed(positions: {outletA: 1, outletB: 2, outletC: 3});
    await show(tester);
    expect(find.byKey(const Key('day.plan')), findsOneWidget);
    expect(find.byKey(const Key('day.map')), findsNothing);
    expect(location.reads, 0, reason: 'the list asks no position');

    await openMap(tester);
    expect(find.byKey(const Key('day.map')), findsOneWidget);
    expect(find.byKey(const Key('day.plan')), findsNothing);

    await tap(tester, find.byKey(const Key('day.view.list')));
    expect(find.byKey(const Key('day.plan')), findsOneWidget);
    expect(find.byKey(const Key('day.map')), findsNothing);

    // The map is kept: back on it, no new position is asked.
    await openMap(tester);
    expect(find.byKey(const Key('day.map')), findsOneWidget);
    expect(location.reads, 1);
  });

  testScreens('S3-10: without tiles — grey background, numbered markers with '
      'statuses, the line in plan order, own position, the attribution; '
      'no network', (tester) async {
    await seed(positions: {outletB: 1, outletA: 2, outletC: 3});
    await visit('v-done', outletB);
    await visit('v-draft', outletA, status: VisitStatus.draft);
    await show(tester);
    await openMap(tester);

    final map = tester.widget<FlutterMap>(find.byKey(const Key('day.map')));
    expect(map.options.backgroundColor, SfaMapColors.background);
    expect(find.byType(TileLayer), findsNothing);

    expect(number(tester, outletB), '1');
    expect(number(tester, outletA), '2');
    expect(number(tester, outletC), '3');
    expect(statusIcon(tester, outletB), SfaStatus.success.icon);
    expect(statusIcon(tester, outletA), Icons.timelapse);
    expect(statusIcon(tester, outletC), Icons.radio_button_unchecked);
    expect(
      find.bySemanticsLabel('2. Corner Shop, In progress'),
      findsOneWidget,
    );

    expect(route(tester), const [
      LatLng(52.23, 21.01),
      LatLng(52.23, 21.00),
      LatLng(52.23, 21.02),
    ]);
    expect(find.byKey(const Key('day.map.me')), findsOneWidget);
    expect(
      find.text('© Stadia Maps © OpenMapTiles © OpenStreetMap contributors'),
      findsOneWidget,
    );
    expect(network.clients, 0, reason: 'no tile requests without a key');
  });

  testScreens('the dark theme: dark tiles, background, route and attribution', (
    tester,
  ) async {
    work = fieldWork(
      db,
      dir,
      location: location,
      maps: maps,
      clock: () => now,
      tiles: MapTiles(apiKey: 'k-1', cacheDirectory: '${dir.path}/tiles'),
    );
    await seed(positions: {outletB: 1, outletA: 2});
    await show(tester, dark: true);
    await openMap(tester);

    final layer = tester.widget<TileLayer>(find.byType(TileLayer));
    expect(layer.urlTemplate, contains('/tiles/alidade_smooth_dark/'));
    final map = tester.widget<FlutterMap>(find.byKey(const Key('day.map')));
    expect(map.options.backgroundColor, SfaMapColors.backgroundDark);
    final route = tester.widget<PolylineLayer>(
      find.byKey(const Key('day.map.route')),
    );
    expect(route.polylines.single.color, SfaMapColors.routeDark);
    final attribution = tester.widget<Text>(
      find.byKey(const Key('day.map.attribution')),
    );
    expect(attribution.style?.color, SfaMapColors.textDark);
  });

  testScreens('the light theme: the light tiles', (tester) async {
    work = fieldWork(
      db,
      dir,
      location: location,
      maps: maps,
      clock: () => now,
      tiles: MapTiles(apiKey: 'k-1', cacheDirectory: '${dir.path}/tiles'),
    );
    await seed(positions: {outletB: 1, outletA: 2});
    await show(tester);
    await openMap(tester);

    final layer = tester.widget<TileLayer>(find.byType(TileLayer));
    expect(layer.urlTemplate, contains('/tiles/alidade_smooth/'));
  });

  testScreens('a cancelled planned visit is red with its icon', (tester) async {
    await seed(positions: {outletA: 1, outletB: 2, outletC: 3});
    await visit('v-cancelled', outletC, cancelled: true);
    await show(tester);
    await openMap(tester);
    expect(statusIcon(tester, outletC), Icons.cancel_outlined);
    final badge = tester.widget<Icon>(
      find.byKey(Key('day.map.status.plan-$outletC')),
    );
    expect(badge.color, SfaMapColors.cancelled);
  });

  testScreens('no order in the plan: nearest neighbour from the worker', (
    tester,
  ) async {
    await seed();
    await show(tester);
    // The list keeps the plan's order: by name without positions.
    await openMap(tester);
    // The worker is at Kiosk (21.02), then Big Market, then Corner Shop.
    expect(number(tester, outletC), '1');
    expect(number(tester, outletB), '2');
    expect(number(tester, outletA), '3');
    expect(route(tester), const [
      LatLng(52.23, 21.02),
      LatLng(52.23, 21.01),
      LatLng(52.23, 21.00),
    ]);
  });

  testScreens('no position: no blue dot, the map still shows the plan', (
    tester,
  ) async {
    location.enabled = false;
    await seed(positions: {outletA: 1, outletB: 2, outletC: 3});
    await show(tester);
    await openMap(tester);
    expect(find.byKey(const Key('day.map.me')), findsNothing);
    expect(find.byKey(Key('day.map.marker.plan-$outletA')), findsOneWidget);

    // «My location» asks again through the wrapper.
    location.enabled = true;
    await tap(tester, find.byKey(const Key('day.map.locate')));
    expect(find.byKey(const Key('day.map.me')), findsOneWidget);
  });

  testScreens('an outlet without coordinates keeps its number, off the map', (
    tester,
  ) async {
    await seed(
      positions: {outletA: 1, outletB: 2, outletC: 3},
      points: const {
        outletA: (52.23, 21.00),
        outletB: null,
        outletC: (52.23, 21.02),
      },
    );
    await show(tester);
    await openMap(tester);
    expect(number(tester, outletA), '1');
    expect(find.byKey(Key('day.map.marker.plan-$outletB')), findsNothing);
    expect(number(tester, outletC), '3');
    expect(route(tester), hasLength(2));
  });

  testScreens('no plan: a message instead of the map', (tester) async {
    await seedField(db);
    await show(tester);
    await openMap(tester);
    expect(find.text('No planned visits today.'), findsOneWidget);
  });

  testScreens('no coordinates: a message instead of the map', (tester) async {
    await seed(points: const {outletA: null, outletB: null, outletC: null});
    await show(tester);
    await openMap(tester);
    expect(
      find.text('The outlets of today\'s plan have no coordinates.'),
      findsOneWidget,
    );
  });

  testScreens('a marker opens the outlet card with «Start visit» and '
      '«Navigate»', (tester) async {
    await seed(positions: {outletA: 1, outletB: 2, outletC: 3});
    await show(tester);
    await openMap(tester);

    await tap(tester, find.byKey(Key('day.map.marker.plan-$outletB')));
    expect(find.byKey(const Key('outlet.planned')), findsOneWidget);
    expect(find.text('Big Market'), findsWidgets);
    expect(find.byKey(const Key('outlet.start.slice1_visit')), findsOneWidget);

    await tap(tester, find.byKey(const Key('outlet.navigate')));
    expect(maps.opened, [(52.23, 21.01, 'Big Market')]);
    expect(find.byKey(const Key('outlet.navigate_failed')), findsNothing);

    maps.opens = false;
    await tap(tester, find.byKey(const Key('outlet.navigate')));
    expect(find.byKey(const Key('outlet.navigate_failed')), findsOneWidget);

    // «Start visit» is the path of the list: the visit starts at this outlet.
    await tap(tester, find.byKey(const Key('outlet.start.slice1_visit')));
    final started = await db.select(db.visits).getSingle();
    expect(started.outletId, outletB);
  });

  testScreens('a finished planned visit opens to read, as from the list '
      '(ADR-0048 p. 6)', (tester) async {
    await seed(positions: {outletA: 1, outletB: 2, outletC: 3});
    await visit('v-done', outletB);
    await show(tester);
    await openMap(tester);

    await tap(tester, find.byKey(Key('day.map.marker.plan-$outletB')));
    expect(find.byKey(const Key('visit.closed')), findsOneWidget);
    expect(find.byKey(const Key('outlet.navigate')), findsNothing);
    expect(find.byKey(const Key('outlet.planned')), findsNothing);
  });

  testScreens('the list card has no «Navigate»', (tester) async {
    await seed(positions: {outletA: 1, outletB: 2, outletC: 3});
    await show(tester);
    await tap(tester, find.byKey(Key('day.plan.plan-$outletA')));
    expect(find.byKey(const Key('outlet.planned')), findsOneWidget);
    expect(find.byKey(const Key('outlet.navigate')), findsNothing);
  });
}
