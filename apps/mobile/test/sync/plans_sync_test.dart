import 'dart:convert';
import 'dart:io';

import 'package:drift/drift.dart' show OrderingTerm;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/sync/sync_service.dart';

import '../helpers/fake_api.dart';
import '../helpers/pull_server.dart';
import '../helpers/sku_config.dart';
import '../helpers/sync_harness.dart';

Map<String, Object?> planJson(
  String id,
  String date, {
  String outlet = outletId,
  String? template,
  int? position,
  bool active = true,
}) => {
  'id': id,
  'user_id': 'CCCCCCCC-0000-4000-8000-000000000001',
  'outlet_id': outlet,
  'date': date,
  'template_key': template,
  'position': position,
  'active': active,
};

const p1 = 'BBBBBBBB-0000-4000-8000-000000000001';
const p2 = 'bbbbbbbb-0000-4000-8000-000000000002';
const p3 = 'bbbbbbbb-0000-4000-8000-000000000003';

void main() {
  late Directory dir;
  late SyncHarness h;
  late PullServer server;

  setUp(() async {
    dir = Directory.systemTemp.createTempSync('sfa_plans_sync_test');
    h = await SyncHarness.create(dir);
    server = PullServer({
      outletsStream: [
        [outletJson(outletId)],
      ],
      plansStream: [
        [
          planJson(p1, '2026-10-16', template: 'audit', position: 2),
          planJson(p2, '2026-10-16'),
        ],
        [planJson(p3, '2026-10-17', position: 1)],
      ],
    });
    h.api.routes[pullPath] = (_, body) => server(body);
    h.api.routes[configPath(1)] = (_, _) =>
        FakeReply(200, jsonDecode(skuConfig()) as Map<String, Object?>);
  });

  tearDown(() async {
    expect(h.errors, isEmpty);
    await h.dispose();
    dir.deleteSync(recursive: true);
  });

  Future<List<PlannedVisitRow>> plans() => (h.db.select(
    h.db.visitPlans,
  )..orderBy([(p) => OrderingTerm.asc(p.id)])).get();

  group('stream plans (ADR-0041, ADR-0045)', () {
    test('asked with the other streams; pages are applied with ids in lower '
        'case', () async {
      await h.sync.sync();

      expect(server.asked.first, contains(plansStream));
      final rows = await plans();
      expect(
        [for (final r in rows) (r.id, r.date, r.templateKey, r.position)],
        [
          (p1.toLowerCase(), '2026-10-16', 'audit', 2),
          (p2, '2026-10-16', null, null),
          (p3, '2026-10-17', null, 1),
        ],
      );
      expect(await h.state(SyncState.cursor(plansStream)), 'plans:2');
      expect(await h.state(SyncState.fullFetch(plansStream)), isNull);
    });

    test('a planned visit dropped from the plan goes; a changed one is '
        'replaced', () async {
      await h.sync.sync();
      server.pages[plansStream]!.add([
        planJson(p2, '2026-10-16', active: false),
        planJson(p3, '2026-10-18', position: 4),
      ]);

      await h.sync.sync();

      expect(
        [for (final r in await plans()) (r.id, r.date)],
        [(p1.toLowerCase(), '2026-10-16'), (p3, '2026-10-18')],
      );
    });

    test('scope_changed: the stream starts over and planned visits it no '
        'longer delivers go', () async {
      await h.sync.sync();
      server.scopeChanged.add(plansStream);
      server.pages[plansStream] = [
        [planJson(p3, '2026-10-17')],
      ];

      await h.sync.sync();

      expect([for (final r in await plans()) r.id], [p3]);
      expect(await h.state(SyncState.fullFetch(plansStream)), isNull);
    });

    test('a server without the stream: nothing applied, the other streams '
        'go on', () async {
      server.pages.remove(plansStream);
      h.api.routes[pullPath] = (_, body) {
        final reply = server(body);
        (reply.body['streams']! as Map).remove(plansStream);
        return reply;
      };

      await h.sync.sync();

      expect(await plans(), isEmpty);
      expect(await h.db.select(h.db.outlets).get(), hasLength(1));
      expect(await h.state(SyncState.cursor(plansStream)), isNull);
    });

    test('the cleanup deletes planned visits before yesterday', () async {
      await h.sync.sync();
      // 2026-10-18 local: yesterday is the 17th.
      h.clock.now = DateTime.utc(2026, 10, 18, 9);
      server.pages[plansStream]!.add([planJson(p2, '2026-10-15')]);

      await h.sync.sync();

      expect([for (final r in await plans()) r.id], [p3]);
    });
  });
}
