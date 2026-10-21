import 'dart:convert';

import 'package:drift/drift.dart' show Value;
import 'package:sfa/data/db/database.dart';

import 'fake_api.dart' show userId;
import 'field_harness.dart' show outletA;

// Task 4.11: a supervisor's phone as a pull leaves it (ADR-0056, ADR-0059).

const memberId = 'dddddddd-0000-4000-8000-000000000001';
const otherMemberId = 'dddddddd-0000-4000-8000-000000000002';
const teamOutletId = '55555555-0000-4000-8000-000000000001';

/// `team_status` as stored from a pull; [lastSync] of Anna.
Map<String, Object?> teamStatusJson({
  String computedAt = '2026-10-18T12:32:00Z',
  String? annaLastSync = '2026-10-18T11:00:00Z',
}) => {
  'computed_at': computedAt,
  'date': '2026-10-18',
  'members': [
    {
      'user_id': memberId,
      'planned': 8,
      'planned_done': 3,
      'completed': 3,
      'outside_geofence': 1,
      'last_visit': {
        'outlet_id': teamOutletId,
        'outlet_name': 'Team Shop',
        'started_at': '2026-10-18T11:30:00Z',
        'finished_at': '2026-10-18T11:50:00Z',
      },
      'last_sync_at': annaLastSync,
    },
    {
      'user_id': otherMemberId,
      'planned': 0,
      'planned_done': 0,
      'completed': 0,
      'outside_geofence': 0,
      'last_visit': null,
      'last_sync_at': null,
    },
  ],
};

/// A supervisor with Anna and Boris, a team outlet and Anna's plan there on 2026-10-18; the
/// outlets of [seedField] are the supervisor's own.
Future<void> seedTeam(AppDatabase db, {Map<String, Object?>? status}) async {
  await db
      .into(db.syncState)
      .insertOnConflictUpdate(
        SyncStateCompanion.insert(
          key: SyncState.teamStatus,
          value: Value(jsonEncode(status ?? teamStatusJson())),
        ),
      );
  for (final (id, name) in [(memberId, 'Anna'), (otherMemberId, 'Boris')]) {
    await db
        .into(db.teamMembers)
        .insert(
          TeamMembersCompanion.insert(
            id: id,
            name: name,
            role: TeamRole.fieldWorker,
            supervisorId: const Value(userId),
          ),
        );
  }
  await db
      .into(db.outlets)
      .insert(
        OutletsCompanion.insert(
          id: teamOutletId,
          externalCode: 'EXT-TEAM',
          name: 'Team Shop',
          address: const Value('5 Team Street'),
          timezone: 'Europe/Warsaw',
          attributes: '{}',
          active: true,
          own: const Value(false),
        ),
      );
  for (final (id, user, outlet, position) in [
    ('plan-anna-1', memberId, teamOutletId, 1),
    ('plan-anna-2', memberId, outletA, 2),
    ('plan-me', userId, outletA, 1),
  ]) {
    await db
        .into(db.visitPlans)
        .insert(
          VisitPlansCompanion.insert(
            id: id,
            userId: Value(user),
            outletId: outlet,
            date: '2026-10-18',
            position: Value(position),
          ),
        );
  }
}
