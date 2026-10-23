import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/sync/app_version.dart';
import 'package:sfa/sync/sync_status.dart';
import 'package:sfa_config/sfa_config.dart' show maxSchemaVersion;

import '../helpers/fake_api.dart';
import '../helpers/sync_harness.dart';

const _v1 = 'aaaaaaaa-0000-4000-8000-000000000001';

/// ADR-0044: the app tells its version, keeps the minimum of every answer, and its sync status
/// says «update the app» only while it is older. ADR-0069 p. 6 (task 7.8): it keeps the latest
/// released version too and offers it until the worker closes the strip for that version.
void main() {
  group('isOutdated', () {
    test('compares major, minor, patch, then the build number', () {
      expect(isOutdated('1.4.0+12', '1.4.0+12'), isFalse);
      expect(isOutdated('1.4.0+13', '1.4.0+12'), isFalse);
      expect(isOutdated('1.4.0+11', '1.4.0+12'), isTrue);
      expect(isOutdated('1.4.0', '1.4.0+1'), isTrue);
      expect(isOutdated('1.10.0+1', '1.9.9+99'), isFalse);
      expect(isOutdated('1.9.9+99', '1.10.0'), isTrue);
      expect(isOutdated('0.1.0-beta+3', '0.1.0+3'), isFalse);
    });

    test('an unknown side never asks for an update', () {
      expect(isOutdated(null, '9.0.0'), isFalse);
      expect(isOutdated('1.0.0', null), isFalse);
      expect(isOutdated('dev', '9.0.0'), isFalse);
      expect(isOutdated('1.0.0', 'latest'), isFalse);
    });

    test('parseAppVersion: the API rule', () {
      expect(parseAppVersion(' 1.4.0+12 '), [1, 4, 0, 12]);
      expect(parseAppVersion('1.4.0'), [1, 4, 0, 0]);
      for (final v in ['1.4', '1.4.0.1', 'v1.4.0', '1.4.0+', '1.4.0+b1']) {
        expect(parseAppVersion(v), isNull, reason: v);
      }
    });
  });

  group('with the API', () {
    late Directory dir;
    late SyncHarness h;

    setUp(() async {
      dir = Directory.systemTemp.createTempSync('sfa_app_version_test');
      h = await SyncHarness.create(dir, appVersion: '1.3.0+5');
    });

    tearDown(() async {
      expect(h.errors, isEmpty);
      await h.dispose();
      dir.deleteSync(recursive: true);
    });

    Future<String?> stored() async =>
        (await (h.db.select(h.db.syncState)
                  ..where((s) => s.key.equals(SyncState.minAppVersion)))
                .getSingleOrNull())
            ?.value;

    Future<String?> latest() async =>
        (await (h.db.select(h.db.syncState)
                  ..where((s) => s.key.equals(SyncState.latestAppVersion)))
                .getSingleOrNull())
            ?.value;

    test('keeps the latest version; the minimum without it clears it; no minimum changes nothing', () async {
      var headers = <String, String>{
        minAppVersionHeader: '1.0.0',
        latestAppVersionHeader: '1.4.0',
      };
      h.api.routes[pullPath] = (_, _) => FakeReply(200, pullBody(), headers);
      await h.sync.sync();
      expect(await latest(), '1.4.0');
      var status = await h.sync.watchStatus().first;
      expect(status.availableAppVersion, '1.4.0');
      expect(status.appUpdateRequired, isFalse);
      expect(status.appBlocked, isFalse);

      // A proxy page has no minimum: it says nothing about either.
      headers = {};
      await h.sync.sync();
      expect(await latest(), '1.4.0');

      // The release was withdrawn: the API sends the minimum alone.
      headers = {minAppVersionHeader: '1.0.0'};
      await h.sync.sync();
      expect(await latest(), isNull);
      status = await h.sync.watchStatus().first;
      expect(status.availableAppVersion, isNull);
    });

    test('a 426 keeps the latest version too', () async {
      h.api.routes[pullPath] = (_, _) => const FakeReply(
        426,
        {
          'statusCode': 426,
          'error': 'Upgrade Required',
          'message': 'Update the app',
          'code': 'app_update_required',
          'min_app_version': '1.4.0',
        },
        {minAppVersionHeader: '1.4.0', latestAppVersionHeader: '1.5.0'},
      );
      await h.sync.sync();
      expect(await latest(), '1.5.0');
      // A required update says more: no «Update available» next to «Update the app».
      final status = await h.sync.watchStatus().first;
      expect(status.appUpdateRequired, isTrue);
      expect(status.availableAppVersion, isNull);
    });

    test('the same or an older latest version offers nothing', () async {
      var released = '1.3.0';
      h.api.routes[pullPath] = (_, _) => FakeReply(200, pullBody(), {
        minAppVersionHeader: '1.0.0',
        latestAppVersionHeader: released,
      });
      // 1.3.0+5 is a build of 1.3.0: up to date.
      await h.sync.sync();
      expect((await h.sync.watchStatus().first).availableAppVersion, isNull);
      released = '1.2.9';
      await h.sync.sync();
      expect((await h.sync.watchStatus().first).availableAppVersion, isNull);
      released = 'latest';
      await h.sync.sync();
      expect((await h.sync.watchStatus().first).availableAppVersion, isNull);
    });

    test(
      'closed for a version: hidden for it, shown again for a newer one',
      () async {
        var released = '1.4.0';
        h.api.routes[pullPath] = (_, _) => FakeReply(200, pullBody(), {
          minAppVersionHeader: '1.0.0',
          latestAppVersionHeader: released,
        });
        await h.sync.sync();
        final statuses = <SyncStatus>[];
        final watching = h.sync.watchStatus().listen(statuses.add);
        await pumpEventQueue();
        expect(statuses.last.availableAppVersion, '1.4.0');

        await h.sync.dismissAppUpdate('1.4.0');
        await pumpEventQueue();
        expect(statuses.last.availableAppVersion, isNull);
        await h.sync.sync();
        await pumpEventQueue();
        expect(statuses.last.availableAppVersion, isNull);

        released = '1.5.0';
        await h.sync.sync();
        await pumpEventQueue();
        expect(statuses.last.availableAppVersion, '1.5.0');
        await watching.cancel();
      },
    );

    test(
      'offline nothing changes: the last known version is still offered',
      () async {
        h.api.routes[pullPath] = (_, _) => FakeReply(200, pullBody(), {
          minAppVersionHeader: '1.0.0',
          latestAppVersionHeader: '1.4.0',
        });
        await h.sync.sync();
        h.api.routes[pullPath] = (_, _) => const FakeReply.offline();
        await h.sync.sync();
        final status = await h.sync.watchStatus().first;
        expect(status.availableAppVersion, '1.4.0');
        expect(status.appBlocked, isFalse);
      },
    );

    test('every request tells the version and the schema version', () async {
      h.api.routes[pullPath] = (_, _) => FakeReply(200, pullBody());
      await h.sync.sync();
      final pull = h.api.requests.firstWhere((r) => r.path == pullPath);
      expect(pull.headers[appVersionHeader], '1.3.0+5');
      expect(pull.headers[schemaVersionHeader], '$maxSchemaVersion');
    });

    test(
      'a 426 pull keeps the minimum and still sends the outbox (S3-8)',
      () async {
        await h.addVisit(_v1);
        h.api.routes[pullPath] = (_, _) => const FakeReply(
          426,
          {
            'statusCode': 426,
            'error': 'Upgrade Required',
            'message': 'Update the app',
            'code': 'app_update_required',
            'min_app_version': '1.4.0+12',
          },
          {minAppVersionHeader: '1.4.0+12'},
        );
        h.api.routes[visitPath(_v1)] = (_, _) => const FakeReply(
          201,
          {'missing_photo_ids': <String>[]},
          {minAppVersionHeader: '1.4.0+12'},
        );

        final statuses = <SyncStatus>[];
        final watching = h.sync.watchStatus().listen(statuses.add);
        await h.sync.sync();
        await pumpEventQueue();

        expect(h.paths, [pullPath, visitPath(_v1)]);
        expect(await stored(), '1.4.0+12');
        final last = statuses.last;
        expect(last.pendingVisits, 0);
        expect(last.requiredAppVersion, '1.4.0+12');
        expect(last.installedAppVersion, '1.3.0+5');
        expect(last.appUpdateRequired, isTrue);
        expect(last.appBlocked, isTrue);
        await watching.cancel();
      },
    );

    test(
      'a lowered minimum clears the update; no header changes nothing',
      () async {
        var minimum = '1.4.0';
        h.api.routes[pullPath] = (_, _) =>
            FakeReply(200, pullBody(), {minAppVersionHeader: minimum});
        await h.sync.sync();
        expect((await h.sync.watchStatus().first).appUpdateRequired, isTrue);

        minimum = '1.2.0';
        await h.sync.sync();
        expect(await stored(), '1.2.0');
        final status = await h.sync.watchStatus().first;
        expect(status.appUpdateRequired, isFalse);
        expect(status.requiredAppVersion, isNull);
        expect(status.installedAppVersion, isNull);

        h.api.routes[pullPath] = (_, _) => FakeReply(200, pullBody());
        await h.sync.sync();
        expect(await stored(), '1.2.0');
      },
    );

    test('the same minimum again is stored after another writer changed it (background task)', () async {
      h.api.routes[pullPath] = (_, _) =>
          FakeReply(200, pullBody(), {minAppVersionHeader: '1.4.0'});
      await h.sync.sync();
      expect(await stored(), '1.4.0');
      // The background task, with its own interceptor, stored a lowered minimum meanwhile.
      await h.db
          .into(h.db.syncState)
          .insertOnConflictUpdate(
            SyncStateCompanion.insert(
              key: SyncState.minAppVersion,
              value: const Value('1.2.0'),
            ),
          );
      await h.sync.sync();
      expect(await stored(), '1.4.0');
      expect((await h.sync.watchStatus().first).appUpdateRequired, isTrue);
    });

    test(
      'a visit in progress or an unsent outbox keeps the screen away',
      () async {
        await h.db
            .into(h.db.syncState)
            .insert(
              SyncStateCompanion.insert(
                key: SyncState.minAppVersion,
                value: const Value('2.0.0'),
              ),
            );
        await h.visits.createDraft(
          id: _v1,
          userId: userId,
          projectId: projectId,
          outletId: outletId,
          configVersion: 1,
          templateKey: 'slice1_visit',
          startedAt: h.clock.now,
        );
        var status = await h.sync.watchStatus().first;
        expect(status.visitInProgress, isTrue);
        expect(status.appUpdateRequired, isTrue);
        expect(status.appBlocked, isFalse);

        await h.visits.saveAnswer(_v1, 'shelf_ok', true);
        await h.visits.complete(_v1, finishedAt: h.clock.now);
        status = await h.sync.watchStatus().first;
        expect(status.visitInProgress, isFalse);
        expect(status.pendingVisits, 1);
        expect(status.appBlocked, isFalse);
      },
    );
  });
}
