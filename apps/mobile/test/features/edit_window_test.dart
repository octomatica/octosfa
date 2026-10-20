import 'dart:io';

import 'package:drift/drift.dart' show Value;
import 'package:flutter_test/flutter_test.dart';
import 'package:sfa/api/generated/models/sync_cancel_reason.dart';
import 'package:sfa/data/db/database.dart';
import 'package:sfa/data/field_data.dart';
import 'package:sfa/features/visit/visit_context.dart';
import 'package:sfa/features/visit/visit_screen.dart' show cancelReasonName;

import '../helpers/closing.dart';

// Task 3.11, Г5, ADR-0040 p. 3: the edit window as the server counts it; the settings of cancel
// and correction from the pull (ADR-0041 p. 4).

void main() {
  group('editWindowEnd', () {
    test('the midnight after the visit day in the outlet zone', () {
      // 23:30 in Warsaw on the 18th is still the 18th there.
      expect(
        editWindowEnd(DateTime.utc(2026, 10, 18, 21, 30), 'Europe/Warsaw', 0),
        DateTime.utc(2026, 10, 18, 22),
      );
      expect(
        editWindowEnd(DateTime.utc(2026, 10, 18, 9), 'Asia/Tokyo', 0),
        DateTime.utc(2026, 10, 18, 15),
      );
    });

    test('plus the hours of the project, on the clock of the outlet across a '
        'time change', () {
      // Warsaw leaves summer time at 03:00 on 25 October 2026.
      expect(
        editWindowEnd(DateTime.utc(2026, 10, 24, 10), 'Europe/Warsaw', 6),
        DateTime.utc(2026, 10, 25, 5),
      );
    });

    test('an unknown or missing zone falls back to the phone', () {
      final at = DateTime.utc(2026, 10, 18, 9);
      final local = at.toLocal();
      final phone = DateTime(local.year, local.month, local.day + 1, 2).toUtc();
      expect(editWindowEnd(at, 'Mars/Olympus', 2), phone);
      expect(editWindowEnd(at, null, 2), phone);
    });
  });

  group('settings of the pull', () {
    late Directory dir;
    late AppDatabase db;
    late FieldData data;

    setUp(() async {
      dir = Directory.systemTemp.createTempSync('sfa_edit_window_test');
      db = await AppDatabase.open(File('${dir.path}/sfa.db'), 'd1' * 32);
      data = FieldData(db);
    });

    tearDown(() async {
      await db.close();
      dir.deleteSync(recursive: true);
    });

    Future<void> store(String? json) => db
        .into(db.syncState)
        .insertOnConflictUpdate(
          SyncStateCompanion.insert(
            key: SyncState.settings,
            value: Value(json),
          ),
        );

    test('read as the pull stored them', () async {
      await seedSettings(db, editWindowHours: 4);
      expect(await data.editWindowHours(), 4);
      expect(
        [for (final r in await data.cancelReasons()) r.name],
        ['No access', 'Outlet closed', 'Old reason'],
      );
    });

    test('none yet, from a server before slice 3 or broken: no window hours '
        'and no reasons', () async {
      expect(await data.editWindowHours(), 0);
      expect(await data.cancelReasons(), isEmpty);
      await store('{"mark_rest_on_shelf": true}');
      expect(await data.editWindowHours(), 0);
      expect(await data.markRestOnShelf(), isTrue);
      await store(
        '{"edit_window_hours": -1, "cancel_reasons": '
        '[{"key": "a"}, 7, {"key": "b", "name": "B", "active": true}]}',
      );
      expect(await data.editWindowHours(), 0);
      expect([for (final r in await data.cancelReasons()) r.key], ['b']);
      await store('not json');
      expect(await data.cancelReasons(), isEmpty);
    });
  });

  test('a reason the phone does not know is named by its key', () {
    const reasons = [
      SyncCancelReason(
        key: 'outlet_closed',
        name: 'Outlet closed',
        active: true,
      ),
    ];
    expect(cancelReasonName(reasons, 'outlet_closed'), 'Outlet closed');
    expect(cancelReasonName(reasons, 'gone'), 'gone');
    expect(cancelReasonName(reasons, null), '');
  });
}
