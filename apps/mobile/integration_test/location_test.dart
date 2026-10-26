// Integration test of task L.5 on a device or emulator against the API in containers
// (integration_test/stack.sh): positions the location wrapper takes while the project has the log
// on reach the server with their source and visit, thinned, and a batch whose answer was lost in a
// killed app is sent again without duplicates (G-1, G-2, G-3; ADR-0124).
//
//   integration_test/stack.sh up
//   fvm flutter test integration_test/location_test.dart --dart-define-from-file=integration_test/stack.json
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:sfa/data/visits.dart' show GeoPoint;
import 'package:sfa/features/visit/visit_context.dart' show loadTimeZones;
import 'package:sfa/location/geolocation.dart';
import 'package:sfa/location/location_log.dart';
import 'package:timezone/timezone.dart' as tz;
import 'package:uuid/uuid.dart';

import '../test/helpers/field_harness.dart' show FakeLocation;
import 'sync_stack.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  late Stack stack;
  Server? server;
  late String project;

  setUp(() async {
    stack = await Stack.create();
    server = await Server.signIn();
    project = await stack.projectId;
  });

  tearDown(() async {
    // The other tests of the stand run with the log as it was set up: off.
    await server?.setLocationLog(project, false);
    server?.close();
    server = null;
    await stack.dispose();
  });

  test('G-1–G-3: the points of a visit and of the day map reach the server '
      'once, with their source and visit', () async {
    // The points and «today» of the project fall on one day.
    await awayFromMidnight();
    await server!.setLocationLog(project, true);
    // The pull brings the switch.
    await stack.sync.sync();

    final platform = FakeLocation(fix: const GeoPoint(52.23, 21.01, 8));
    final location = Geolocation(
      platform,
      log: LocationLog(stack.db, onError: (e, s) => fail('log error: $e\n$s')),
    );
    final visitId = const Uuid().v4();
    // The day map opened three times at one place: one point (G-2).
    for (var i = 0; i < 3; i++) {
      await location.current(source: LocationSource.dayMap);
    }
    await location.current(source: LocationSource.visitStart, visitId: visitId);
    platform.fix = const GeoPoint(52.24, 21.02, 5);
    await location.current(source: LocationSource.photo, visitId: visitId);
    await location.current(
      source: LocationSource.visitFinish,
      visitId: visitId,
    );
    final ids = {
      for (final p in await stack.db.select(stack.db.locationPoints).get())
        p.id,
    };
    expect(ids, hasLength(4));
    expect(platform.reads, 6);

    // The server takes the batch, its answer is lost: the app is killed then (G-3).
    stack = await stack.killDuringSession(
      stack.api,
      (r) => r.uri.path.endsWith('/location-points') ? Break.answer : null,
      upOnly: true,
    );
    expect(await stack.db.select(stack.db.locationPoints).get(), hasLength(4));
    await stack.sync.sync();
    expect(await stack.db.select(stack.db.locationPoints).get(), isEmpty);

    loadTimeZones();
    final today = tz.TZDateTime.now(tz.getLocation('Europe/Warsaw'));
    final date =
        '${today.year}-${today.month.toString().padLeft(2, '0')}-'
        '${today.day.toString().padLeft(2, '0')}';
    final points = [
      for (final p in await server!.locationPoints(
        project,
        await stack.userId,
        date,
      ))
        if (ids.contains(p['id'])) p,
    ];
    expect(
      [for (final p in points) (p['source'], p['visit_id'])],
      unorderedEquals([
        ('day_map', null),
        ('visit_start', visitId),
        ('photo', visitId),
        ('visit_finish', visitId),
      ]),
    );
    final photo = points.firstWhere((p) => p['source'] == 'photo');
    expect((photo['lat'], photo['accuracy_m']), (52.24, 5));
  });
}
